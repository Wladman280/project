// Supabase Edge Function: создание учеников/учителей, сброс пароля и полное удаление кабинета.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const PROTECTED_ADMIN_ID = "9f1cffb6-d2e4-4e20-b7d0-0d95416cab74";

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: corsHeaders });

function key(newName: string, oldName: string) {
  const all = Deno.env.get(newName);
  return (all && JSON.parse(all).default) || Deno.env.get(oldName)!;
}

const options = { persistSession: false, autoRefreshToken: false };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return reply({ error: "Нужен POST-запрос" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const authorization = req.headers.get("Authorization");
    if (!authorization) return reply({ error: "Нужно войти" }, 401);

    const caller = createClient(
      url,
      key("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY"),
      { auth: options, global: { headers: { Authorization: authorization } } }
    );

    const [check, me] = await Promise.all([
      caller.rpc("is_teacher"),
      caller.auth.getUser(authorization.replace(/^Bearer\\s+/i, "")),
    ]);
    if (check.error || me.error || !me.data.user) {
      return reply({ error: "Вход не подтверждён. Войдите заново" }, 401);
    }
    if (check.data !== true) {
      return reply({ error: "Управлять кабинетами может только учитель" }, 403);
    }

    const input = await req.json().catch(() => null);
    if (!input || typeof input !== "object") {
      return reply({ error: "Некорректные данные запроса" }, 400);
    }

    // Секретный ключ создаётся/используется только после проверки учителя.
    const admin = createClient(
      url,
      key("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY"),
      { auth: options }
    );

    if (input.action === "list_teachers") {
      const teachers = await admin.from("teachers").select("user_id");
      if (teachers.error) return reply({ error: "Не удалось определить роли кабинетов" }, 500);
      return reply({ teacher_ids: (teachers.data ?? []).map((row) => row.user_id) });
    }

    if (input.action === "delete_user") {
      const userId = String(input.user_id ?? "").trim();
      if (!UUID.test(userId)) return reply({ error: "Некорректный ID кабинета" }, 400);
      if (userId === PROTECTED_ADMIN_ID) {
        return reply({ error: "Главный администратор защищён от удаления" }, 403);
      }
      if (userId === me.data.user.id) {
        return reply({ error: "Нельзя удалить собственный кабинет" }, 403);
      }

      // Удаляем только личный аватар из приватного bucket.
      // Общий bucket site-media и общий файл преподавателя не затрагиваются.
      const avatar = await admin.storage.from("avatars").remove([`${userId}/avatar.jpg`]);
      if (avatar.error) {
        return reply({ error: "Не удалось удалить личный аватар; кабинет не удалён: " + avatar.error.message }, 500);
      }

      const deleted = await admin.auth.admin.deleteUser(userId);
      if (deleted.error) {
        return reply({ error: "Аватар удалён, но кабинет не удалён: " + deleted.error.message }, 400);
      }

      // FK ON DELETE CASCADE очищают профиль, контакты, личные/групповые
      // сообщения пользователя, членство, звонки, push и presence.
      return reply({ deleted: true, user_id: userId });
    }

    if (input.action === "reset_password") {
      const studentId = String(input.student_id ?? "");
      const newPassword = String(input.password ?? "");
      if (!UUID.test(studentId)) return reply({ error: "Некорректный ID кабинета" }, 400);
      if (studentId === PROTECTED_ADMIN_ID || studentId === me.data.user.id) {
        return reply({ error: "Нельзя изменить пароль этого кабинета через управление пользователями" }, 403);
      }
      if (newPassword.length < 8 || newPassword.length > 72) {
        return reply({ error: "Пароль должен быть от 8 до 72 знаков" }, 400);
      }

      const profile = await caller
        .from("student_profiles")
        .select("id")
        .eq("id", studentId)
        .maybeSingle();
      if (!profile.data) return reply({ error: "Кабинет не найден" }, 404);

      const updated = await admin.auth.admin.updateUserById(studentId, {
        password: newPassword,
      });
      if (updated.error) {
        return reply({ error: "Supabase не принял пароль: " + updated.error.message }, 400);
      }
      return reply({ reset: true, email: updated.data.user.email });
    }

    const name = String(input.name ?? "").trim();
    const email = String(input.email ?? "").trim().toLowerCase();
    const password = String(input.password ?? "");
    const role = input.role === "teacher" ? "teacher" : input.role === "student" || input.role == null ? "student" : null;

    if (!role) return reply({ error: "Выберите роль: ученик или учитель" }, 400);
    if (!name || name.length > 100) {
      return reply({ error: "Укажите имя (до 100 знаков)" }, 400);
    }
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
      return reply({ error: "Проверьте email" }, 400);
    }
    if (password.length < 8 || password.length > 72) {
      return reply({ error: "Пароль должен быть от 8 до 72 знаков" }, 400);
    }

    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: name, role },
    });
    if (created.error) {
      const exists =
        created.error.code === "email_exists" ||
        /already.*registered/i.test(created.error.message);
      return reply(
        { error: exists ? "Аккаунт с таким email уже есть" : "Аккаунт не создан: " + created.error.message },
        400
      );
    }

    const id = created.data.user.id;

    // Профиль создаётся триггером Auth; обновляем его от имени учителя.
    const profile = await caller
      .from("student_profiles")
      .update({ full_name: name })
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (profile.error || !profile.data) {
      await admin.auth.admin.deleteUser(id);
      return reply({ error: "Не удалось создать профиль. Новый аккаунт отменён." }, 500);
    }

    if (role === "teacher") {
      const teacher = await admin.from("teachers").insert({ user_id: id });
      if (teacher.error) {
        await admin.auth.admin.deleteUser(id);
        return reply({ error: "Не удалось назначить роль учителя. Новый аккаунт отменён." }, 500);
      }
    } else {
      const contact = await admin.from("student_contacts").upsert({
        student_id: id,
        email,
      });
      if (contact.error) {
        await admin.auth.admin.deleteUser(id);
        return reply({ error: "Не удалось сохранить контакт. Новый аккаунт отменён." }, 500);
      }
    }

    return reply({ id, email, role, warning: "" });
  } catch (error) {
    console.error(error);
    return reply({ error: "Ошибка на сервере. Подробности в логах функции" }, 500);
  }
});
