import { supabase } from './supabase';

export const AVATARS_BUCKET = 'avatars';
export const MAX_AVATAR_SIZE_BYTES = 2 * 1024 * 1024; // 2 МБ
export const ALLOWED_AVATAR_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;

export function getAvatarObjectPath(userId: string): string {
  return `${userId}/avatar`;
}

export function validateAvatarFile(file: File): string | null {
  if (!ALLOWED_AVATAR_MIME_TYPES.includes(file.type as (typeof ALLOWED_AVATAR_MIME_TYPES)[number])) {
    return 'Поддерживаются только изображения JPG, PNG, WebP или GIF';
  }
  if (file.size > MAX_AVATAR_SIZE_BYTES) {
    return 'Размер файла не должен превышать 2 МБ';
  }
  return null;
}

/**
 * Загружает аватар пользователя в публичный бакет Supabase Storage (`avatars/<userId>/avatar`)
 * с перезаписью (`upsert: true`) и возвращает публичный URL с cache-buster параметром.
 */
export async function uploadUserAvatar(userId: string, file: File): Promise<string> {
  const validationError = validateAvatarFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const path = getAvatarObjectPath(userId);
  const { error } = await supabase.storage.from(AVATARS_BUCKET).upload(path, file, {
    upsert: true,
    contentType: file.type,
    cacheControl: '3600',
  });

  if (error) {
    throw new Error('Не удалось загрузить файл в хранилище. Попробуйте ещё раз.');
  }

  const { data } = supabase.storage.from(AVATARS_BUCKET).getPublicUrl(path);
  return `${data.publicUrl}?v=${Date.now()}`;
}

/** Удаляет файл аватара пользователя из Supabase Storage. */
export async function removeUserAvatar(userId: string): Promise<void> {
  const path = getAvatarObjectPath(userId);
  const { error } = await supabase.storage.from(AVATARS_BUCKET).remove([path]);
  if (error) {
    throw new Error('Не удалось удалить файл аватара. Попробуйте ещё раз.');
  }
}
