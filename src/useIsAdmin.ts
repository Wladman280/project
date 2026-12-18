import { useEffect, useState } from "react";
import { supabase } from "./supabase";

/** true, если вошедший пользователь — администратор (таблица admins) */
export function useIsAdmin() {
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    supabase.rpc("is_admin").then(({ data }) => setIsAdmin(data === true));
  }, []);
  return isAdmin;
}
