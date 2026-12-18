// Вход по логину. Supabase Auth требует email, поэтому логин хранится как
// технический адрес логин@u.de29.ru. Письма на него не отправляются.
// Старые аккаунты с настоящим email по-прежнему входят по email.
export const LOGIN_DOMAIN = "u.de29.ru";

export const toAuthEmail = (input: string) => {
  const v = input.trim().toLowerCase();
  return v.includes("@") ? v : `${v}@${LOGIN_DOMAIN}`;
};

export const displayLogin = (email: string) =>
  email.toLowerCase().endsWith("@" + LOGIN_DOMAIN)
    ? email.slice(0, -(LOGIN_DOMAIN.length + 1))
    : email;
