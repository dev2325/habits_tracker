import { CheckCircle2, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import { EmailConfirmationRequiredError } from '../api/authErrors';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AuthFormProps {
  onLogin: (email: string, password: string) => Promise<void>;
  onRegister: (name: string, email: string, password: string) => Promise<void>;
}

export function AuthForm({ onLogin, onRegister }: AuthFormProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    if (mode === 'register' && trimmedName.length < 2) {
      setError('Имя должно содержать минимум 2 символа');
      return;
    }

    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Введите корректный email');
      return;
    }

    if (mode === 'login' && password.length < 1) {
      setError('Введите пароль');
      return;
    }

    if (mode === 'register' && password.length < 6) {
      setError('Пароль должен содержать минимум 6 символов');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await onLogin(trimmedEmail, password);
      } else {
        await onRegister(trimmedName, trimmedEmail, password);
      }
    } catch (err) {
      if (err instanceof EmailConfirmationRequiredError) {
        setNotice(err.message);
        setMode('login');
        setPassword('');
      } else if (err instanceof ApiError || err instanceof Error) {
        setError(err.message);
      } else {
        setError('Не удалось выполнить запрос. Попробуйте ещё раз.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="brand-badge">
            <Sparkles size={22} />
          </div>
          <div>
            <h1>Habits Tracker</h1>
            <p>Маленькие шаги каждый день формируют результат</p>
          </div>
        </div>

        <div className="auth-tabs" role="tablist" aria-label="Авторизация">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
            onClick={() => switchMode('login')}
          >
            Вход
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
            onClick={() => switchMode('register')}
          >
            Регистрация
          </button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form" noValidate>
          {mode === 'register' && (
            <div className="form-field">
              <label htmlFor="auth-name">Имя</label>
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                placeholder="Как к вам обращаться?"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={submitting}
              />
            </div>
          )}

          <div className="form-field">
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="form-field">
            <label htmlFor="auth-password">Пароль</label>
            <input
              id="auth-password"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder={mode === 'login' ? 'Введите пароль' : 'Минимум 6 символов'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
            />
          </div>

          {notice && (
            <div className="success-banner" role="status">
              {notice}
            </div>
          )}

          {error && (
            <div className="error-banner" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="btn btn-primary btn-full" disabled={submitting}>
            {submitting
              ? 'Подождите...'
              : mode === 'login'
                ? 'Войти в аккаунт'
                : 'Создать аккаунт'}
          </button>
        </form>

        <ul className="auth-highlights">
          <li>
            <CheckCircle2 size={15} /> Ежедневные отметки и 7-дневный трекер
          </li>
          <li>
            <CheckCircle2 size={15} /> Подсчёт текущих и лучших стриков
          </li>
          <li>
            <CheckCircle2 size={15} /> Тепловая карта активности и аналитика
          </li>
        </ul>
      </div>
    </div>
  );
}
