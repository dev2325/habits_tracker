import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AvatarModal } from '../components/AvatarModal';
import type { User } from '../types';
import { resetSupabaseMock, storageBucketMock, storageMock } from './supabaseMock';

vi.mock('../api/supabase', async () => (await import('./supabaseMock')).supabaseModule);

const BASE_USER: User = {
  id: 'u-1',
  name: 'Елена',
  email: 'elena@example.com',
  avatarUrl: null,
  createdAt: '2026-12-01T00:00:00Z',
};

describe('AvatarModal (Supabase Storage)', () => {
  beforeEach(() => {
    resetSupabaseMock(null);
  });

  it('rejects unsupported file types and files larger than 2 MB', async () => {
    const onClose = vi.fn();
    const onAvatarUpdated = vi.fn().mockResolvedValue(undefined);

    render(
      <AvatarModal
        isOpen
        user={BASE_USER}
        onClose={onClose}
        onAvatarUpdated={onAvatarUpdated}
      />,
    );

    const input = screen.getByLabelText('Выбрать файл аватара');

    const txtFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [txtFile] } });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Поддерживаются только изображения JPG, PNG, WebP или GIF',
    );
    expect(storageBucketMock.upload).not.toHaveBeenCalled();

    const bigFile = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'huge.png', {
      type: 'image/png',
    });
    fireEvent.change(input, { target: { files: [bigFile] } });
    expect(screen.getByRole('alert')).toHaveTextContent('Размер файла не должен превышать 2 МБ');
    expect(storageBucketMock.upload).not.toHaveBeenCalled();
  });

  it('uploads a valid image to avatars/<userId>/avatar, updates profile and closes', async () => {
    const onClose = vi.fn();
    const onAvatarUpdated = vi.fn().mockResolvedValue(undefined);

    render(
      <AvatarModal
        isOpen
        user={BASE_USER}
        onClose={onClose}
        onAvatarUpdated={onAvatarUpdated}
      />,
    );

    const input = screen.getByLabelText('Выбрать файл аватара');
    const pngFile = new File([new Uint8Array([137, 80, 78, 71])], 'avatar.png', {
      type: 'image/png',
    });
    fireEvent.change(input, { target: { files: [pngFile] } });

    await waitFor(() => {
      expect(onAvatarUpdated).toHaveBeenCalledTimes(1);
    });

    expect(storageMock.from).toHaveBeenCalledWith('avatars');
    expect(storageBucketMock.upload).toHaveBeenCalledWith('u-1/avatar', pngFile, {
      upsert: true,
      contentType: 'image/png',
      cacheControl: '3600',
    });
    expect(onAvatarUpdated.mock.calls[0][0]).toMatch(
      /^https:\/\/example\.supabase\.co\/storage\/v1\/object\/public\/avatars\/u-1\/avatar\?v=\d+$/,
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('removes an existing avatar from Storage and clears profile avatarUrl', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onAvatarUpdated = vi.fn().mockResolvedValue(undefined);

    render(
      <AvatarModal
        isOpen
        user={{ ...BASE_USER, avatarUrl: 'https://example.supabase.co/avatars/u-1/avatar?v=1' }}
        onClose={onClose}
        onAvatarUpdated={onAvatarUpdated}
      />,
    );

    expect(screen.getByAltText('Аватар Елена')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(onAvatarUpdated).toHaveBeenCalledWith(null);
    });
    expect(storageBucketMock.remove).toHaveBeenCalledWith(['u-1/avatar']);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape key press', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <AvatarModal
        isOpen
        user={BASE_USER}
        onClose={onClose}
        onAvatarUpdated={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
