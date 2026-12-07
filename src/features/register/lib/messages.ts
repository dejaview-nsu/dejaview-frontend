import { USERNAME_TAKEN_MESSAGE } from "@/entities/session";

export const REGISTER_MESSAGES = {
  emailRequired: "Введите email",
  emailInvalid: "Введите корректный email",
  birthYearRequired: "Укажите год рождения",
  birthYearFormat: "Введите год рождения в формате YYYY",
  birthYearTooEarly: "Введите корректный год рождения",
  birthYearInFuture: "Год рождения не может быть больше текущего года",
  passwordRequired: "Введите пароль",
  passwordMismatch: "Пароли не совпадают",
} as const;

export const REGISTER_SERVER_MESSAGES: Partial<Record<string, string>> = {
  AUTH_EMAIL_TAKEN: "Пользователь с таким email уже существует",
  AUTH_USERNAME_TAKEN: USERNAME_TAKEN_MESSAGE,
  INTERNAL_ERROR: "Произошла ошибка. Попробуйте позже",
};
