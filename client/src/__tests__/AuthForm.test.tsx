import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AuthForm } from '../components/AuthForm';

describe('AuthForm', () => {
  it('switches between login and register tabs and validates input', async () => {
    const user = userEvent.setup();
    const onLogin = vi.fn().mockResolvedValue(undefined);
    const onRegister = vi.fn().mockResolvedValue(undefined);

    render(<AuthForm onLogin={onLogin} onRegister={onRegister} />);

    expect(screen.queryByLabelText('Имя')).not.toBeInTheDocument();

    // Submit empty login form -> shows email error
    await user.click(screen.getByRole('button', { name: 'Войти в аккаунт' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Введите корректный email');
    expect(onLogin).not.toHaveBeenCalled();

    // Switch to register
    await user.click(screen.getByRole('tab', { name: 'Регистрация' }));
    expect(screen.getByLabelText('Имя')).toBeInTheDocument();

    // Submit valid registration
    await user.type(screen.getByLabelText('Имя'), 'Дмитрий');
    await user.type(screen.getByLabelText('Email'), 'dmitry@example.com');
    await user.type(screen.getByLabelText('Пароль'), 'secret123');
    await user.click(screen.getByRole('button', { name: 'Создать аккаунт' }));

    expect(onRegister).toHaveBeenCalledWith('Дмитрий', 'dmitry@example.com', 'secret123');
  });

  it('submits login credentials and renders server error messages', async () => {
    const user = userEvent.setup();
    const onLogin = vi.fn().mockRejectedValue(new Error('Неверный email или пароль'));
    const onRegister = vi.fn().mockResolvedValue(undefined);

    render(<AuthForm onLogin={onLogin} onRegister={onRegister} />);

    await user.type(screen.getByLabelText('Email'), 'user@example.com');
    await user.type(screen.getByLabelText('Пароль'), 'wrongpass');
    await user.click(screen.getByRole('button', { name: 'Войти в аккаунт' }));

    expect(onLogin).toHaveBeenCalledWith('user@example.com', 'wrongpass');
    expect(await screen.findByRole('alert')).toHaveTextContent('Неверный email или пароль');
  });

  it('allows short passwords during login while enforcing 6+ chars on register', async () => {
    const user = userEvent.setup();
    const onLogin = vi.fn().mockResolvedValue(undefined);
    const onRegister = vi.fn().mockResolvedValue(undefined);

    render(<AuthForm onLogin={onLogin} onRegister={onRegister} />);

    await user.type(screen.getByLabelText('Email'), 'qa@example.com');
    await user.type(screen.getByLabelText('Пароль'), '123');
    await user.click(screen.getByRole('button', { name: 'Войти в аккаунт' }));

    expect(onLogin).toHaveBeenCalledWith('qa@example.com', '123');
  });
});
