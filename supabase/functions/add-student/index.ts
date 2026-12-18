// Supabase Edge Function: создание учеников/учителей, сброс пароля и полное удаление кабинета.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const LOGIN_DOMAIN = "u.de29.ru";
const LOGIN_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
// Логин без @ превращается в технический email; настоящий email остаётся как есть.
const toAuthEmail = (v: string) => {
  const x = v.trim().toLowerCase();
  return x.includes("@") ? x : `${x}@${LOGIN_DOMAIN}`;
};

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

    const [check, adminCheck, me] = await Promise.all([
      caller.rpc("is_teacher"),
      caller.rpc("is_admin"),
      caller.auth.getUser(authorization.replace(/^Bearer\s+/i, "")),
    ]);
    if (adminCheck.error) {
      return reply({ error: "Роль администратора не настроена: выполните src/10_admin_roles.sql в Supabase" }, 500);
    }
    const isAdmin = adminCheck.data === true;
    if (check.error || me.error || !me.data.user) {
      return reply({ error: "Вход не подтверждён. Войдите заново" }, 401);
    }
    if (check.data !== true && !isAdmin) {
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

    // Роль кабинета: admin / teacher / student
    const roleOf = async (id: string): Promise<"admin" | "teacher" | "student"> => {
      const [a, t] = await Promise.all([
        admin.from("admins").select("user_id").eq("user_id", id).maybeSingle(),
        admin.from("teachers").select("user_id").eq("user_id", id).maybeSingle(),
      ]);
      if (a.data) return "admin";
      if (t.data) return "teacher";
      return "student";
    };
    // Учитель управляет только учениками; администратор — всеми, кроме администраторов
    const canManage = (target: string) =>
      target === "student" || (target === "teacher" && isAdmin);

    // Учитель управляет только своими и общими учениками; админ — любыми
    const owns = async (id: string) => {
      if (isAdmin) return true;
      const r = await admin.from("student_profiles").select("teacher_id").eq("id", id).maybeSingle();
      return !r.data || r.data.teacher_id == null || r.data.teacher_id === me.data.user.id;
    };

    if (input.action === "list_accounts") {
      const [teachers, admins, users] = await Promise.all([
        admin.from("teachers").select("user_id"),
        admin.from("admins").select("user_id"),
        admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
      ]);
      if (teachers.error || admins.error || users.error) {
        return reply({ error: "Не удалось определить роли кабинетов" }, 500);
      }
      const adminIds = new Set((admins.data ?? []).map((r) => r.user_id));
      const teacherIds = new Set((teachers.data ?? []).map((r) => r.user_id));
      let visible = users.data.users;
      if (!isAdmin) {
        const owners = await admin.from("student_profiles").select("id, teacher_id");
        const mine = new Set(
          (owners.data ?? [])
            .filter((r) => r.teacher_id == null || r.teacher_id === me.data.user.id)
            .map((r) => r.id)
        );
        visible = visible.filter(
          (u) => u.id === me.data.user.id || adminIds.has(u.id) || (mine.has(u.id) && !teacherIds.has(u.id))
        );
      }
      return reply({
        me: { id: me.data.user.id, is_admin: isAdmin },
        accounts: visible.map((u) => ({
          id: u.id,
          email: u.email ?? "",
          role: adminIds.has(u.id) ? "admin" : teacherIds.has(u.id) ? "teacher" : "student",
        })),
      });
    }

    if (input.action === "delete_user") {
      const userId = String(input.user_id ?? "").trim();
      if (!UUID.test(userId)) return reply({ error: "Некорректный ID кабинета" }, 400);
      if (userId === me.data.user.id) {
        return reply({ error: "Нельзя удалить собственный кабинет" }, 403);
      }
      const target = await roleOf(userId);
      if (target === "admin") {
        return reply({ error: "Администратор защищён от удаления" }, 403);
      }
      if (!canManage(target)) {
        return reply({ error: "Учитель может удалять только учеников. Учителей удаляет администратор" }, 403);
      }
      if (!(await owns(userId))) {
        return reply({ error: "Это ученик другого учителя" }, 403);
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
      if (studentId === me.data.user.id) {
        return reply({ error: "Свой пароль меняйте в разделе «Профиль»" }, 403);
      }
      if (newPassword.length < 8 || newPassword.length > 72) {
        return reply({ error: "Пароль должен быть от 8 до 72 знаков" }, 400);
      }
      const target = await roleOf(studentId);
      if (target === "admin" || !canManage(target) || !(await owns(studentId))) {
        return reply({ error: "Нет прав менять пароль этого кабинета" }, 403);
      }
      const exists = await admin.auth.admin.getUserById(studentId);
      if (exists.error || !exists.data.user) return reply({ error: "Кабинет не найден" }, 404);

      const updated = await admin.auth.admin.updateUserById(studentId, {
        password: newPassword,
      });
      if (updated.error) {
        return reply({ error: "Supabase не принял пароль: " + updated.error.message }, 400);
      }
      return reply({ reset: true, email: updated.data.user.email });
    }

    if (input.action === "set_login") {
      const userId = String(input.user_id ?? "");
      const login = String(input.login ?? "").trim().toLowerCase();
      if (!UUID.test(userId)) return reply({ error: "Некорректный ID кабинета" }, 400);
      if (!LOGIN_RE.test(login)) {
        return reply({ error: "Логин: 3–32 знака, латиница, цифры, точка, дефис, подчёркивание" }, 400);
      }
      const target = await roleOf(userId);
      const own = userId === me.data.user.id;
      if (!own && (target === "admin" || !canManage(target) || !(await owns(userId)))) {
        return reply({ error: "Нет прав менять логин этого кабинета" }, 403);
      }
      const newEmail = `${login}@${LOGIN_DOMAIN}`;
      const upd = await admin.auth.admin.updateUserById(userId, { email: newEmail, email_confirm: true });
      if (upd.error) {
        const taken = upd.error.code === "email_exists" || /already|registered/i.test(upd.error.message);
        return reply({ error: taken ? "Этот логин уже занят" : "Логин не изменён: " + upd.error.message }, 400);
      }
      await admin.from("student_contacts").update({ email: newEmail }).eq("student_id", userId);
      return reply({ login, email: newEmail });
    }

    const name = String(input.name ?? "").trim();
    const login = String(input.login ?? input.email ?? "").trim().toLowerCase();
    const email = toAuthEmail(login);
    const password = String(input.password ?? "");
    const role = input.role === "teacher" ? "teacher" : input.role === "student" || input.role == null ? "student" : null;

    if (!role) return reply({ error: "Выберите роль: ученик или учитель" }, 400);
    if (!name || name.length > 100) {
      return reply({ error: "Укажите имя (до 100 знаков)" }, 400);
    }
    if (!login.includes("@") && !LOGIN_RE.test(login)) {
      return reply({ error: "Логин: 3–32 знака, латиница, цифры, точка, дефис, подчёркивание" }, 400);
    }
    if (login.includes("@") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(login)) {
      return reply({ error: "Проверьте логин" }, 400);
    }
    if (role === "teacher" && !isAdmin) {
      return reply({ error: "Учителей регистрирует только администратор" }, 403);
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
        { error: exists ? "Такой логин уже занят" : "Аккаунт не создан: " + created.error.message },
        400
      );
    }

    const id = created.data.user.id;
    let warning = "";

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

    // Ученик принадлежит учителю, который его создал. Созданный админом — общий
    if (role === "student" && !isAdmin) {
      await admin.from("student_profiles").update({ teacher_id: me.data.user.id }).eq("id", id);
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
        // Контакт нужен только для списков; логин берётся из самого аккаунта
        console.error("student_contacts", contact.error);
        warning = "Аккаунт создан, но контакт не сохранён: " + contact.error.message;
      }
    }

    return reply({ id, email, login, role, warning });
  } catch (error) {
    console.error(error);
    return reply({ error: "Ошибка на сервере. Подробности в логах функции" }, 500);
  }
});
