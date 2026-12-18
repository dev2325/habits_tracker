import { supabase } from './supabase';

export interface HabitLogRecord {
  id: string;
  habit_id: string;
  completed_date: string;
  note: string | null;
}

export interface HabitNoteSearchMatch {
  id: string;
  habit_id?: string;
  habit_title?: string;
  completed_date?: string;
  note: string;
  similarity?: number;
}

function extractInvokeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) {
      return msg;
    }
  }
  return fallback;
}

export async function fetchHabitLogForDate(
  habitId: string,
  completedDate: string,
): Promise<HabitLogRecord | null> {
  if (typeof supabase.from !== 'function') {
    return null;
  }

  const { data, error } = await supabase
    .from('habit_logs')
    .select('id, habit_id, completed_date, note')
    .eq('habit_id', habitId)
    .eq('completed_date', completedDate)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || 'Не удалось загрузить запись лога привычки');
  }

  return (data as HabitLogRecord | null) ?? null;
}

export async function saveHabitNote(logId: string, note: string): Promise<void> {
  if (!supabase.functions || typeof supabase.functions.invoke !== 'function') {
    throw new Error('Клиент Supabase Functions недоступен');
  }

  const { data, error } = await supabase.functions.invoke('habit-notes-ai', {
    body: {
      action: 'save',
      log_id: logId,
      note,
    },
  });

  if (error) {
    throw new Error(extractInvokeError(error, 'Не удалось сохранить заметку'));
  }

  if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string') {
    throw new Error(data.error);
  }
}

function normalizeSearchResults(raw: unknown): HabitNoteSearchMatch[] {
  let list: unknown[] = [];

  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const candidate = obj.results ?? obj.notes ?? obj.matches ?? obj.data;
    if (Array.isArray(candidate)) {
      list = candidate;
    }
  }

  return list
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => ({
      id: typeof item.id === 'string' ? item.id : `match-${idx}`,
      habit_id: typeof item.habit_id === 'string' ? item.habit_id : undefined,
      habit_title: typeof item.habit_title === 'string' ? item.habit_title : undefined,
      completed_date: typeof item.completed_date === 'string' ? item.completed_date : undefined,
      note: typeof item.note === 'string' ? item.note : '',
      similarity: typeof item.similarity === 'number' ? item.similarity : undefined,
    }))
    .filter((item) => item.note.trim().length > 0);
}

export async function searchHabitNotes(query: string): Promise<HabitNoteSearchMatch[]> {
  if (!supabase.functions || typeof supabase.functions.invoke !== 'function') {
    throw new Error('Клиент Supabase Functions недоступен');
  }

  const { data, error } = await supabase.functions.invoke('habit-notes-ai', {
    body: {
      action: 'search',
      query,
    },
  });

  if (error) {
    throw new Error(extractInvokeError(error, 'Не удалось выполнить поиск по заметкам'));
  }

  if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string') {
    throw new Error(data.error);
  }

  return normalizeSearchResults(data);
}
