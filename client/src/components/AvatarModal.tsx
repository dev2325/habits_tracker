import { Camera, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ALLOWED_AVATAR_MIME_TYPES,
  removeUserAvatar,
  uploadUserAvatar,
  validateAvatarFile,
} from '../api/avatarStorage';
import type { User } from '../types';

interface AvatarModalProps {
  isOpen: boolean;
  user: User;
  onClose: () => void;
  onAvatarUpdated: (avatarUrl: string | null) => Promise<void>;
}

export function AvatarModal({ isOpen, user, onClose, onAvatarUpdated }: AvatarModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, busy, onClose]);

  if (!isOpen) {
    return null;
  }

  const userInitial = (user.name.trim()[0] ?? user.email[0] ?? 'U').toUpperCase();

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Сбрасываем input, чтобы можно было повторно выбрать тот же файл
    e.target.value = '';
    if (!file) return;

    const validationError = validateAvatarFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const publicUrl = await uploadUserAvatar(user.id, file);
      await onAvatarUpdated(publicUrl);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось обновить аватар');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    setBusy(true);
    setError(null);
    try {
      await removeUserAvatar(user.id);
      await onAvatarUpdated(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить аватар');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="modal-dialog modal-dialog-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="avatar-modal-title"
      >
        <div className="modal-header">
          <h2 id="avatar-modal-title">Аватар профиля</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={busy}
            aria-label="Закрыть окно"
          >
            <X size={18} />
          </button>
        </div>

        <div className="avatar-modal-body">
          <div className="avatar-preview-wrap">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={`Аватар ${user.name}`}
                className="avatar-preview-img"
              />
            ) : (
              <span className="avatar-preview-fallback" aria-hidden="true">
                {userInitial}
              </span>
            )}
          </div>

          <p className="avatar-modal-hint">
            JPG, PNG, WebP или GIF до 2 МБ. Файл хранится в Supabase Storage.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept={ALLOWED_AVATAR_MIME_TYPES.join(',')}
            onChange={handleFileChange}
            className="sr-only"
            aria-label="Выбрать файл аватара"
            disabled={busy}
          />

          {error && (
            <div className="error-banner" role="alert">
              {error}
            </div>
          )}

          <div className="avatar-modal-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
            >
              {user.avatarUrl ? <Camera size={16} /> : <Upload size={16} />}
              {busy ? 'Загрузка...' : user.avatarUrl ? 'Заменить фото' : 'Загрузить фото'}
            </button>

            {user.avatarUrl && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleRemove}
                disabled={busy}
              >
                <Trash2 size={16} />
                Удалить
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
