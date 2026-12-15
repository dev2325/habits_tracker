export class EmailConfirmationRequiredError extends Error {
  constructor() {
    super('Аккаунт создан. Подтвердите email по ссылке из письма, затем войдите.');
    this.name = 'EmailConfirmationRequiredError';
  }
}

interface AuthErrorLike {
  code?: string;
  status?: number;
  message?: string;
}

/** Преобразует ошибки Supabase Auth в понятные русские сообщения. */
export function mapAuthError(error: unknown): Error {
  if (error instanceof EmailConfirmationRequiredError) {
    return error;
  }
  const e = (error ?? {}) as AuthErrorLike;
  switch (e.code) {
    case 'invalid_credentials':
      return new Error('Неверный email или пароль');
    case 'email_not_confirmed':
      return new Error('Email не подтверждён. Проверьте почту и перейдите по ссылке из письма.');
    case 'user_already_exists':
    case 'email_exists':
      return new Error('Пользователь с таким email уже зарегистрирован');
    case 'weak_password':
      return new Error('Слишком простой пароль. Используйте минимум 6 символов.');
    case 'validation_failed':
    case 'email_address_invalid':
      return new Error('Введите корректный email');
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
    case 'over_sms_send_rate_limit':
      return new Error('Слишком много попыток. Подождите немного и повторите.');
    default:
      break;
  }
  if (e.status === 429) {
    return new Error('Слишком много попыток. Подождите немного и повторите.');
  }
  if (error instanceof Error && /fetch|network/i.test(error.message)) {
    return new Error('Нет соединения с сервером. Проверьте интернет и попробуйте ещё раз.');
  }
  return new Error('Не удалось выполнить запрос. Попробуйте ещё раз.');
}
