import { zAuthUsername } from "@/shared/api";

export const USERNAME_TAKEN_MESSAGE = "Это имя пользователя уже занято";

export const validateUsername = (value: string): { message: string } | null => {
  if (value.length === 0) return { message: "Введите имя пользователя" };

  if (value.length < 3) return { message: "Введите не менее 3 символов" };

  if (value.length > 30) return { message: "Имя пользователя должно содержать не более 30 символов" };

  if (!zAuthUsername.safeParse(value).success) {
    return { message: "Имя пользователя может содержать только латинские буквы, цифры и нижнее подчёркивание" };
  }

  return null;
};
