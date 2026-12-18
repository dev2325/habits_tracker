import {
  Archive,
  BarChart3,
  CheckCircle2,
  ListChecks,
  LogOut,
  Plus,
  RefreshCw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiClient } from './api/client';
import { supabase } from './api/supabase';
import { AchievementsAnalytics } from './components/AchievementsAnalytics';
import { AuthForm } from './components/AuthForm';
import { AvatarModal } from './components/AvatarModal';
import { HabitCard } from './components/HabitCard';
import { HabitModal } from './components/HabitModal';
import { SmartNotesSearch } from './components/SmartNotesSearch';
import { StatsDashboard } from './components/StatsDashboard';
import { AuthProvider, useAuth } from './context/AuthContext';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  type AchievementsResponse,
  type Habit,
  type HabitCategory,
  type HabitInput,
  type StatsOverview,
} from './types';
import { formatTodayHeading, getLocalToday } from './utils/dates';

type ActiveTab = 'habits' | 'achievements' | 'stats';

export function HabitsAppContent() {
  const { user, loading: authLoading, login, register, updateAvatar, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<ActiveTab>('habits');
  const [habits, setHabits] = useState<Habit[]>([]);
  const [stats, setStats] = useState<StatsOverview | null>(null);
  const [achievementsData, setAchievementsData] = useState<AchievementsResponse | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyHabitIds, setBusyHabitIds] = useState<Set<string>>(new Set());
  const [viewStatus, setViewStatus] = useState<'active' | 'archived'>('active');
  const [selectedCategory, setSelectedCategory] = useState<HabitCategory | 'all'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [deletingHabit, setDeletingHabit] = useState<Habit | null>(null);

  const today = getLocalToday();

  const loadData = useCallback(async () => {
    setDataLoading(true);
    setError(null);
    try {
      const [fetchedHabits, fetchedStats, fetchedAchievements] = await Promise.all([
        apiClient.getHabits(today, 'all'),
        apiClient.getStatsOverview(today),
        Promise.resolve(apiClient.getAchievements?.(today)),
      ]);
      setHabits(fetchedHabits);
      setStats(fetchedStats);
      setAchievementsData(fetchedAchievements ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить данные');
    } finally {
      setDataLoading(false);
    }
  }, [today]);

  const refreshStats = useCallback(async () => {
    try {
      const [nextStats, nextAchievements] = await Promise.all([
        apiClient.getStatsOverview(today),
        Promise.resolve(apiClient.getAchievements?.(today)),
      ]);
      setStats(nextStats);
      if (nextAchievements) {
        setAchievementsData(nextAchievements);
      }
    } catch {
      // Non-blocking background refresh
    }
  }, [today]);

  const refreshAll = useCallback(async () => {
    try {
      const [fetchedHabits, fetchedStats, fetchedAchievements] = await Promise.all([
        apiClient.getHabits(today, 'all'),
        apiClient.getStatsOverview(today),
        Promise.resolve(apiClient.getAchievements?.(today)),
      ]);
      setHabits(fetchedHabits);
      setStats(fetchedStats);
      if (fetchedAchievements) {
        setAchievementsData(fetchedAchievements);
      }
    } catch {
      // Non-blocking background refresh
    }
  }, [today]);

  useEffect(() => {
    if (user) {
      void loadData();
    } else {
      setHabits([]);
      setStats(null);
      setAchievementsData(null);
      setError(null);
      setViewStatus('active');
      setSelectedCategory('all');
    }
  }, [user, loadData]);

  useEffect(() => {
    if (!user) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void refreshAll();
      }, 150);
    };

    const channel = supabase
      .channel(`habit-changes-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'habit_logs' },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'habits' },
        scheduleRefresh,
      )
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [user, refreshAll]);

  const handleOpenCreate = () => {
    setEditingHabit(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (habit: Habit) => {
    setEditingHabit(habit);
    setModalOpen(true);
  };

  const handleSaveHabit = async (input: HabitInput) => {
    if (editingHabit) {
      const updated = await apiClient.updateHabit(editingHabit.id, input, today);
      setHabits((prev) => prev.map((h) => (h.id === updated.id ? updated : h)));
    } else {
      const created = await apiClient.createHabit(input, today);
      setHabits((prev) => [created, ...prev]);
      setViewStatus('active');
    }
    void refreshStats();
  };

  const handleConfirmDelete = async () => {
    if (!deletingHabit) return;
    const targetId = deletingHabit.id;
    setDeletingHabit(null);
    setError(null);
    try {
      await apiClient.deleteHabit(targetId);
      setHabits((prev) => prev.filter((h) => h.id !== targetId));
      void refreshStats();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить привычку');
    }
  };

  const handleToggleDate = async (habitId: string, date: string) => {
    setBusyHabitIds((prev) => new Set(prev).add(habitId));
    setError(null);
    try {
      const res = await apiClient.toggleHabit(habitId, date, today);
      setHabits((prev) => prev.map((h) => (h.id === habitId ? res.habit : h)));
      void refreshStats();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось обновить отметку');
    } finally {
      setBusyHabitIds((prev) => {
        const next = new Set(prev);
        next.delete(habitId);
        return next;
      });
    }
  };

  const handleArchiveHabit = async (habit: Habit) => {
    const habitId = habit.id;
    setBusyHabitIds((prev) => new Set(prev).add(habitId));
    setError(null);
    try {
      const updated = await apiClient.archiveHabit(habitId, today);
      setHabits((prev) => prev.map((h) => (h.id === habitId ? updated : h)));
      void refreshStats();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось архивировать привычку');
    } finally {
      setBusyHabitIds((prev) => {
        const next = new Set(prev);
        next.delete(habitId);
        return next;
      });
    }
  };

  const handleRestoreHabit = async (habit: Habit) => {
    const habitId = habit.id;
    setBusyHabitIds((prev) => new Set(prev).add(habitId));
    setError(null);
    try {
      const updated = await apiClient.restoreHabit(habitId, today);
      setHabits((prev) => prev.map((h) => (h.id === habitId ? updated : h)));
      void refreshStats();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось восстановить привычку');
    } finally {
      setBusyHabitIds((prev) => {
        const next = new Set(prev);
        next.delete(habitId);
        return next;
      });
    }
  };

  const handleChangeViewStatus = (nextStatus: 'active' | 'archived') => {
    setViewStatus(nextStatus);
    setSelectedCategory('all');
  };

  const activeHabits = useMemo(() => habits.filter((h) => !h.isArchived), [habits]);
  const archivedHabits = useMemo(() => habits.filter((h) => Boolean(h.isArchived)), [habits]);
  const statusHabits = viewStatus === 'active' ? activeHabits : archivedHabits;

  const filteredHabits = useMemo(() => {
    if (selectedCategory === 'all') {
      return statusHabits;
    }
    return statusHabits.filter((h) => h.category === selectedCategory);
  }, [statusHabits, selectedCategory]);

  const completedTodayCount = useMemo(
    () => activeHabits.filter((h) => h.completedToday).length,
    [activeHabits],
  );
  const todayPercent =
    activeHabits.length > 0 ? Math.round((completedTodayCount / activeHabits.length) * 100) : 0;

  if (authLoading) {
    return (
      <div className="fullscreen-center">
        <div className="spinner" aria-label="Загрузка" />
        <p>Загружаем ваш профиль...</p>
      </div>
    );
  }

  if (!user) {
    return <AuthForm onLogin={login} onRegister={register} />;
  }

  const userInitial = (user.name.trim()[0] ?? user.email[0] ?? 'U').toUpperCase();

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <div className="header-left">
            <div className="header-brand">
              <span className="brand-dot">
                <Sparkles size={17} />
              </span>
              <span className="brand-name">Habits Tracker</span>
            </div>

            <nav className="nav-tabs" aria-label="Разделы приложения">
              <button
                type="button"
                className={`nav-tab ${activeTab === 'habits' ? 'active' : ''}`}
                onClick={() => setActiveTab('habits')}
              >
                <ListChecks size={16} />
                Привычки
              </button>
              <button
                type="button"
                className={`nav-tab ${activeTab === 'achievements' ? 'active' : ''}`}
                onClick={() => setActiveTab('achievements')}
              >
                <Trophy size={16} />
                Достижения и Аналитика
              </button>
              <button
                type="button"
                className={`nav-tab ${activeTab === 'stats' ? 'active' : ''}`}
                onClick={() => setActiveTab('stats')}
              >
                <BarChart3 size={16} />
                Статистика
              </button>
            </nav>
          </div>

          <div className="header-right">
            <button type="button" className="btn btn-primary btn-sm" onClick={handleOpenCreate}>
              <Plus size={16} />
              <span>Новая привычка</span>
            </button>

            <div className="user-pill">
              <button
                type="button"
                className="user-avatar-btn"
                onClick={() => setAvatarModalOpen(true)}
                aria-label="Изменить аватар профиля"
                title="Изменить аватар"
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={`Аватар ${user.name}`}
                    className="user-avatar-img"
                  />
                ) : (
                  <span className="user-avatar" aria-hidden="true">
                    {userInitial}
                  </span>
                )}
              </button>
              <span className="user-name">{user.name}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={logout}
                aria-label="Выйти из аккаунта"
                title="Выйти"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="main-container">
        {error && (
          <div className="error-banner error-banner-inline" role="alert">
            <span>{error}</span>
            <button type="button" className="btn btn-secondary btn-xs" onClick={() => void loadData()}>
              <RefreshCw size={13} />
              Повторить
            </button>
          </div>
        )}

        {activeTab === 'habits' ? (
          <div className="habits-view">
            <section className="today-banner" aria-label="Прогресс за сегодня">
              <div className="today-banner-text">
                <span className="today-date-label">{formatTodayHeading(today)}</span>
                <h2>
                  {habits.length === 0
                    ? 'Начните формировать полезные привычки'
                    : activeHabits.length === 0
                      ? 'Все привычки находятся в архиве'
                      : completedTodayCount === activeHabits.length
                        ? 'Все привычки на сегодня выполнены!'
                        : `Выполнено сегодня: ${completedTodayCount} из ${activeHabits.length}`}
                </h2>
              </div>

              {activeHabits.length > 0 && (
                <div className="today-banner-progress">
                  <div className="today-pct-row">
                    <span>Дневной прогресс</span>
                    <strong>{todayPercent}%</strong>
                  </div>
                  <div className="progress-track progress-track-lg">
                    <div className="progress-fill" style={{ width: `${todayPercent}%` }} />
                  </div>
                </div>
              )}
            </section>

            {habits.length > 0 && <SmartNotesSearch habits={habits} />}

            {habits.length > 0 && (
              <div className="habits-toolbar">
                <div className="status-switcher" role="group" aria-label="Статус привычек">
                  <button
                    type="button"
                    className={`status-tab ${viewStatus === 'active' ? 'active' : ''}`}
                    aria-pressed={viewStatus === 'active'}
                    onClick={() => handleChangeViewStatus('active')}
                  >
                    Активные ({activeHabits.length})
                  </button>
                  <button
                    type="button"
                    className={`status-tab ${viewStatus === 'archived' ? 'active' : ''}`}
                    aria-pressed={viewStatus === 'archived'}
                    onClick={() => handleChangeViewStatus('archived')}
                  >
                    Архив ({archivedHabits.length})
                  </button>
                </div>

                {statusHabits.length > 0 && (
                  <div className="category-filters" role="group" aria-label="Фильтр по категориям">
                    <button
                      type="button"
                      className={`filter-pill ${selectedCategory === 'all' ? 'active' : ''}`}
                      onClick={() => setSelectedCategory('all')}
                    >
                      Все ({statusHabits.length})
                    </button>
                    {CATEGORY_ORDER.filter((cat) =>
                      statusHabits.some((h) => h.category === cat),
                    ).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        className={`filter-pill ${selectedCategory === cat ? 'active' : ''}`}
                        onClick={() => setSelectedCategory(cat)}
                      >
                        {CATEGORY_LABELS[cat]}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {dataLoading && habits.length === 0 ? (
              <div className="empty-state">
                <div className="spinner" />
                <p>Загружаем привычки...</p>
              </div>
            ) : habits.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">
                  <CheckCircle2 size={32} />
                </div>
                <h3>У вас пока нет привычек</h3>
                <p>
                  Создайте первую привычку, задайте цель на неделю и отмечайте прогресс каждый день.
                </p>
                <button type="button" className="btn btn-primary" onClick={handleOpenCreate}>
                  <Plus size={17} />
                  Создать первую привычку
                </button>
              </div>
            ) : viewStatus === 'archived' && archivedHabits.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon empty-icon-muted">
                  <Archive size={30} />
                </div>
                <h3>Архив пуст</h3>
                <p>
                  Перенесите сюда привычки, которые хотите поставить на паузу — вся история их
                  отметок и достижений сохранится.
                </p>
              </div>
            ) : viewStatus === 'active' && activeHabits.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon empty-icon-muted">
                  <Archive size={30} />
                </div>
                <h3>Все активные привычки в архиве</h3>
                <p>
                  Вы можете восстановить любую привычку из архива без потери истории или создать
                  новую.
                </p>
                <div className="empty-state-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => handleChangeViewStatus('archived')}
                  >
                    Перейти в архив ({archivedHabits.length})
                  </button>
                  <button type="button" className="btn btn-primary" onClick={handleOpenCreate}>
                    <Plus size={17} />
                    Создать привычку
                  </button>
                </div>
              </div>
            ) : filteredHabits.length === 0 ? (
              <div className="empty-state">
                <h3>В этой категории пока пусто</h3>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setSelectedCategory('all')}
                >
                  Показать все привычки
                </button>
              </div>
            ) : (
              <div className="habits-grid">
                {filteredHabits.map((habit) => (
                  <HabitCard
                    key={habit.id}
                    habit={habit}
                    today={today}
                    busy={busyHabitIds.has(habit.id)}
                    onToggleDate={handleToggleDate}
                    onEdit={handleOpenEdit}
                    onDelete={setDeletingHabit}
                    onArchive={handleArchiveHabit}
                    onRestore={handleRestoreHabit}
                  />
                ))}
              </div>
            )}
          </div>
        ) : activeTab === 'achievements' ? (
          achievementsData ? (
            <AchievementsAnalytics data={achievementsData} today={today} />
          ) : (
            <div className="empty-state">
              <div className="spinner" />
              <p>Загружаем достижения...</p>
            </div>
          )
        ) : stats ? (
          <StatsDashboard stats={stats} />
        ) : (
          <div className="empty-state">
            <div className="spinner" />
            <p>Загружаем статистику...</p>
          </div>
        )}
      </main>

      <HabitModal
        open={modalOpen}
        editingHabit={editingHabit}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSaveHabit}
      />

      <AvatarModal
        isOpen={avatarModalOpen}
        user={user}
        onClose={() => setAvatarModalOpen(false)}
        onAvatarUpdated={updateAvatar}
      />

      {deletingHabit && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeletingHabit(null);
          }}
        >
          <div className="modal-dialog modal-dialog-sm" role="dialog" aria-modal="true" aria-labelledby="delete-modal-title">
            <div className="modal-header">
              <h2 id="delete-modal-title">Удалить привычку?</h2>
            </div>
            <p className="confirm-text">
              Привычка <strong>«{deletingHabit.title}»</strong> и вся история её отметок будут
              удалены без возможности восстановления.
            </p>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDeletingHabit(null)}
              >
                Отмена
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void handleConfirmDelete()}>
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <HabitsAppContent />
    </AuthProvider>
  );
}
