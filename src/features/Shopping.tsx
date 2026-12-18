import { useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";
import {
  Check,
  CheckCheck,
  History,
  Link2,
  Lock,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useApp } from "../hooks/AppContext";
import { categories, type PersonalTask, type ShoppingItem } from "../lib/types";
import { ShoppingRow } from "../components/ShoppingRow";
import { PersonalTaskRow } from "../components/PersonalTaskRow";
import { SwipeRow } from "../components/SwipeRow";
import {
  BottomSheet,
  Button,
  EmptyState,
  FilterSelect,
  IconButton,
  Segmented,
} from "../components/ui";
import { ShoppingForm } from "../components/Forms";
import { PersonalTaskForm } from "../components/PersonalTaskForm";
import { AddButton, PagedList, ScreenHeader } from "../components/Compact";
import { LinkImport } from "../components/LinkImportLoader";
import { kyivDate, longDate, money } from "../lib/utils";
import { addDays } from "../lib/plant-care";
import { groceryCatalogCategory } from "../lib/grocery-catalog";
export default function Shopping({
  initialSection = null,
  onClearInitialSection,
}: {
  initialSection?: "shopping" | "tasks" | null;
  onClearInitialSection?: () => void;
} = {}) {
  const {
    data,
    userId,
    archive,
    repeat,
    pending,
    addShoppingBatch,
    update,
    remove,
    updatePersonalTask,
    removePersonalTask,
    clearCompletedPersonalTasks,
  } = useApp();
  const [section, setSection] = useState<"shopping" | "tasks">(
      initialSection ?? "shopping",
    ),
    [form, setForm] = useState<ShoppingItem | "new" | null>(null),
    [taskForm, setTaskForm] = useState<PersonalTask | "new" | null>(null),
    [taskView, setTaskView] = useState("active"),
    [history, setHistory] = useState(false),
    [historySearch, setHistorySearch] = useState(""),
    [historyFrom, setHistoryFrom] = useState(""),
    [historyTo, setHistoryTo] = useState(""),
    [importing, setImporting] = useState(false),
    [view, setView] = useState("active"),
    [category, setCategory] = useState("all");
  useEffect(() => {
    if (!initialSection) return;
    setSection(initialSection);
    onClearInitialSection?.();
  }, [initialSection, onClearInitialSection]);
  const current = data.shopping.filter((i) => !i.session_id),
    active = current.filter((i) => !i.purchased),
    done = current.filter((i) => i.purchased);
  const resolveCategory = (item: ShoppingItem) =>
    item.category === "Інше"
      ? groceryCatalogCategory(item.name)
      : item.category;
  const purchasedAtById = new Map<string, string>();
  for (const activity of data.activities) {
    if (
      activity.kind === "shopping" &&
      activity.action === "purchased" &&
      activity.entity_id &&
      !purchasedAtById.has(activity.entity_id)
    ) {
      purchasedAtById.set(activity.entity_id, activity.created_at);
    }
  }
  const safeKyivDate = (raw?: string | null) => {
    const ms = raw ? Date.parse(raw) : NaN;
    return kyivDate(Number.isFinite(ms) ? new Date(ms) : new Date());
  };
  const purchaseDateKey = (item: ShoppingItem) =>
    safeKyivDate(
      item.updated_at || purchasedAtById.get(item.id) || item.created_at,
    );
  const today = kyivDate();
  const tomorrow = addDays(today, 1);
  const yesterday = addDays(today, -1);
  const formatDateHeading = (date: string) => {
    const shortDay = new Intl.DateTimeFormat("uk-UA", {
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }).format(new Date(`${date}T12:00:00Z`));
    if (date === today) return `Сьогодні · ${shortDay}`;
    if (date === yesterday) return `Вчора · ${shortDay}`;
    return longDate(date);
  };
  const filteredActive = active
    .map((item) => ({ item, category: resolveCategory(item) }))
    .filter(
      ({ category: itemCategory }) =>
        category === "all" || itemCategory === category,
    )
    .sort((a, b) => {
      const categoryOrder =
        categories.indexOf(a.category as (typeof categories)[number]) -
        categories.indexOf(b.category as (typeof categories)[number]);
      return categoryOrder || a.item.name.localeCompare(b.item.name, "uk");
    });
  const groupedActive = categories
    .map((name) => ({
      name,
      items: filteredActive.filter((entry) => entry.category === name),
    }))
    .filter((group) => group.items.length > 0);
  const filteredDone = done
    .map((item) => ({
      item,
      category: resolveCategory(item),
      date: purchaseDateKey(item),
    }))
    .filter(
      ({ category: itemCategory }) =>
        category === "all" || itemCategory === category,
    );
  const doneDates = [...new Set(filteredDone.map((entry) => entry.date))].sort(
    (a, b) => b.localeCompare(a),
  );
  const groupedDone = doneDates.map((date) => {
    const entries = filteredDone.filter((entry) => entry.date === date);
    const byCategory = categories
      .map((name) => ({
        name,
        items: entries
          .filter((entry) => entry.category === name)
          .sort((a, b) => a.item.name.localeCompare(b.item.name, "uk")),
      }))
      .filter((group) => group.items.length > 0);
    return {
      date,
      label: formatDateHeading(date),
      categories: byCategory,
    };
  });
  const total = current.reduce((n, i) => n + (i.price ?? 0), 0);
  const myTasks = data.personalTasks.filter(
    (task) => !userId || task.user_id === userId,
  );
  const activeTasks = myTasks
    .filter((task) => !task.completed)
    .sort((a, b) => {
      if (a.due_date && b.due_date) {
        return (
          a.due_date.localeCompare(b.due_date) ||
          b.created_at.localeCompare(a.created_at)
        );
      }
      if (a.due_date) return -1;
      if (b.due_date) return 1;
      return b.created_at.localeCompare(a.created_at);
    });
  const groupedActiveTasks = [
    {
      id: "overdue",
      label: "Прострочені",
      items: activeTasks.filter(
        (task) => Boolean(task.due_date && task.due_date < today),
      ),
    },
    {
      id: "today",
      label: "Сьогодні",
      items: activeTasks.filter((task) => task.due_date === today),
    },
    {
      id: "tomorrow",
      label: "Завтра",
      items: activeTasks.filter((task) => task.due_date === tomorrow),
    },
    {
      id: "upcoming",
      label: "Заплановані",
      items: activeTasks.filter(
        (task) => Boolean(task.due_date && task.due_date > tomorrow),
      ),
    },
    {
      id: "nodate",
      label: "Без дати",
      items: activeTasks.filter((task) => !task.due_date),
    },
  ].filter((group) => group.items.length > 0);
  const doneTasks = myTasks.filter((task) => task.completed);
  const doneTaskEntries = doneTasks.map((task) => ({
    task,
    date: safeKyivDate(task.completed_at || task.updated_at || task.created_at),
  }));
  const doneTaskDates = [...new Set(doneTaskEntries.map((e) => e.date))].sort(
    (a, b) => b.localeCompare(a),
  );
  const groupedDoneTasks = doneTaskDates.map((date) => ({
    date,
    label: formatDateHeading(date),
    items: doneTaskEntries
      .filter((entry) => entry.date === date)
      .sort((a, b) =>
        (
          b.task.completed_at ||
          b.task.updated_at ||
          b.task.created_at
        ).localeCompare(
          a.task.completed_at || a.task.updated_at || a.task.created_at,
        ),
      )
      .map((entry) => entry.task),
  }));
  const historySessions = [...data.sessions]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .filter((session) => {
      const date = safeKyivDate(session.created_at);
      const names = data.shopping
        .filter((item) => item.session_id === session.id)
        .map((item) => item.name)
        .join(" ")
        .toLocaleLowerCase("uk");
      return (
        (!historyFrom || date >= historyFrom) &&
        (!historyTo || date <= historyTo) &&
        (!historySearch ||
          names.includes(historySearch.trim().toLocaleLowerCase("uk")))
      );
    });
  return (
    <section className="screen shopping-screen">
      <ScreenHeader
        title="Справи"
        subtitle={
          section === "shopping"
            ? `${active.length} потрібно купити${total ? ` · ≈ ${money(total)}` : ""}`
            : `${activeTasks.length} активних · тільки ваші`
        }
      >
        {section === "shopping" ? (
          <>
            <IconButton label="Імпорт рецепта" onClick={() => setImporting(true)}>
              <Link2 size={19} />
            </IconButton>
            <AddButton label="Додати товар" onClick={() => setForm("new")} />
          </>
        ) : (
          <AddButton
            label="Додати справу"
            onClick={() => setTaskForm("new")}
          />
        )}
      </ScreenHeader>
      <div
        className="tasks-section-switch"
        role="group"
        aria-label="Розділ справ"
      >
        <button
          type="button"
          aria-pressed={section === "shopping"}
          onClick={() => setSection("shopping")}
        >
          <span className="tasks-section-label">Покупки</span>
          <span className="tasks-section-count">{active.length}</span>
        </button>
        <button
          type="button"
          aria-pressed={section === "tasks"}
          onClick={() => setSection("tasks")}
        >
          <span className="tasks-section-label">
            <Lock size={13} aria-hidden="true" />
            Справи
          </span>
          <span className="tasks-section-count">{activeTasks.length}</span>
        </button>
      </div>
      {section === "shopping" ? (
        <>
          <div className="compact-toolbar">
            <Segmented
              id="shopping-view"
              value={view}
              onChange={setView}
              options={[
                { id: "active", label: `Потрібно · ${active.length}` },
                { id: "done", label: `Куплено · ${done.length}` },
              ]}
            />
            <IconButton label="Історія покупок" onClick={() => setHistory(true)}>
              <History size={18} />
            </IconButton>
          </div>
          <div className="filter-line shopping-filter-line">
            <FilterSelect
              label="Категорія покупок"
              value={category}
              onChange={setCategory}
              active={category !== "all"}
              icon={<SlidersHorizontal size={13} />}
            >
              <option value="all">Усі категорії</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </FilterSelect>
            {view === "done" && done.length > 0 && active.length === 0 && (
              <Button
                className="ghost finish-shopping"
                busy={pending.includes("archive")}
                onClick={() => void archive()}
              >
                <CheckCheck size={15} />
                Завершити
              </Button>
            )}
          </div>
          <div className="screen-panel">
            {view === "active" ? (
              <PagedList
                key={`active-${category}`}
                items={groupedActive}
                render={(group) => (
                  <section className="shopping-category-group" key={group.name}>
                    <h2 className="shopping-category-heading">{group.name}</h2>
                    {group.items.map(({ item }) => (
                      <SwipeRow
                        key={item.id}
                        onSwipeRight={() =>
                          void update(
                            "shopping_items",
                            item.id,
                            { purchased: true },
                            "Куплено",
                          )
                        }
                        onSwipeLeft={() => void remove("shopping_items", item.id)}
                        rightLabel="Куплено"
                        leftLabel="Видалити"
                        rightIcon={<Check size={15} />}
                        leftIcon={<Trash2 size={15} />}
                      >
                        <ShoppingRow item={item} onEdit={() => setForm(item)} />
                      </SwipeRow>
                    ))}
                  </section>
                )}
                empty={
                  <EmptyState
                    title={done.length ? "Усе куплено ✨" : "Список порожній"}
                    description={
                      done.length
                        ? "Можна завершити похід і перенести покупки в історію."
                        : "Додайте товар або інгредієнти з рецепта."
                    }
                  >
                    {done.length > 0 && active.length === 0 && (
                      <Button
                        className="finish-shopping"
                        busy={pending.includes("archive")}
                        onClick={() => void archive()}
                      >
                        <CheckCheck size={15} />
                        Завершити
                      </Button>
                    )}
                  </EmptyState>
                }
              />
            ) : (
              <PagedList
                key={`done-${category}`}
                items={groupedDone}
                render={(dateGroup) => (
                  <section className="shopping-date-group" key={dateGroup.date}>
                    <h2 className="shopping-date-heading">{dateGroup.label}</h2>
                    {dateGroup.categories.map((group) => (
                      <div className="shopping-category-group" key={group.name}>
                        <h3 className="shopping-category-heading">{group.name}</h3>
                        {group.items.map(({ item }) => (
                          <SwipeRow
                            key={item.id}
                            onSwipeRight={() =>
                              void update(
                                "shopping_items",
                                item.id,
                                { purchased: false },
                                "Повернуто до списку",
                              )
                            }
                            onSwipeLeft={() =>
                              void remove("shopping_items", item.id)
                            }
                            rightLabel="Повернути"
                            leftLabel="Видалити"
                            rightIcon={<RotateCcw size={14} />}
                            leftIcon={<Trash2 size={15} />}
                            rightTone="accent"
                          >
                            <ShoppingRow item={item} onEdit={() => setForm(item)} />
                          </SwipeRow>
                        ))}
                      </div>
                    ))}
                  </section>
                )}
                empty={
                  <EmptyState
                    title="Тут будуть куплені товари"
                    description="Відмітьте покупку — вона з’явиться тут."
                  />
                }
              />
            )}
          </div>
        </>
      ) : (
        <>
          <div className="compact-toolbar">
            <Segmented
              id="tasks-view"
              value={taskView}
              onChange={setTaskView}
              options={[
                { id: "active", label: `Активні · ${activeTasks.length}` },
                { id: "done", label: `Виконані · ${doneTasks.length}` },
              ]}
            />
            {taskView === "done" && doneTasks.length > 0 && (
              <Button
                className="ghost clear-done-tasks"
                busy={pending.includes("clear-completed-tasks")}
                onClick={() => void clearCompletedPersonalTasks()}
              >
                <Trash2 size={15} />
                Очистити виконані
              </Button>
            )}
          </div>
          <div className="screen-panel">
            {taskView === "active" ? (
              <PagedList
                key="tasks-active"
                items={groupedActiveTasks}
                render={(group) => (
                  <section
                    className="shopping-category-group task-group"
                    key={group.id}
                  >
                    <h2 className="shopping-category-heading">{group.label}</h2>
                    {group.items.map((task) => (
                      <SwipeRow
                        key={task.id}
                        onSwipeRight={() =>
                          void updatePersonalTask(
                            task.id,
                            { completed: true },
                            "Виконано",
                          )
                        }
                        onSwipeLeft={() => void removePersonalTask(task.id)}
                        rightLabel="Виконано"
                        leftLabel="Видалити"
                        rightIcon={<Check size={15} />}
                        leftIcon={<Trash2 size={15} />}
                      >
                        <PersonalTaskRow
                          task={task}
                          today={today}
                          onEdit={() => setTaskForm(task)}
                        />
                      </SwipeRow>
                    ))}
                  </section>
                )}
                empty={
                  <EmptyState
                    title={
                      doneTasks.length
                        ? "Усі справи виконано ✨"
                        : "Особистих справ ще немає"
                    }
                    description="Цей список бачите тільки ви — партнер не має до нього доступу."
                  >
                    {!doneTasks.length && (
                      <Button onClick={() => setTaskForm("new")}>
                        Додати справу
                      </Button>
                    )}
                  </EmptyState>
                }
              />
            ) : (
              <PagedList
                key="tasks-done"
                items={groupedDoneTasks}
                render={(dateGroup) => (
                  <section className="shopping-date-group" key={dateGroup.date}>
                    <h2 className="shopping-date-heading">{dateGroup.label}</h2>
                    {dateGroup.items.map((task) => (
                      <SwipeRow
                        key={task.id}
                        onSwipeRight={() =>
                          void updatePersonalTask(
                            task.id,
                            { completed: false },
                            "Повернуто до справ",
                          )
                        }
                        onSwipeLeft={() => void removePersonalTask(task.id)}
                        rightLabel="Повернути"
                        leftLabel="Видалити"
                        rightIcon={<RotateCcw size={14} />}
                        leftIcon={<Trash2 size={15} />}
                        rightTone="accent"
                      >
                        <PersonalTaskRow
                          task={task}
                          today={today}
                          onEdit={() => setTaskForm(task)}
                        />
                      </SwipeRow>
                    ))}
                  </section>
                )}
                empty={
                  <EmptyState
                    title="Виконаних справ ще немає"
                    description="Відмітьте справу — вона автоматично перенесеться сюди."
                  />
                }
              />
            )}
          </div>
        </>
      )}
      <AnimatePresence mode="wait">
        {form ? (
          <ShoppingForm
            key="shopping-form"
            item={form === "new" ? undefined : form}
            onClose={() => setForm(null)}
          />
        ) : taskForm ? (
          <PersonalTaskForm
            key="task-form"
            task={taskForm === "new" ? undefined : taskForm}
            onClose={() => setTaskForm(null)}
          />
        ) : importing ? (
          <LinkImport
            key="recipe-import"
            kind="recipe"
            onClose={() => setImporting(false)}
            onRecipe={addShoppingBatch}
          />
        ) : history ? (
          <BottomSheet
            key="history"
            title="Історія покупок"
            onClose={() => setHistory(false)}
            guardChanges={false}
          >
            <div className="history-filters">
              <input
                aria-label="Пошук у покупках"
                placeholder="Знайти товар у покупках"
                value={historySearch}
                onChange={(event) => setHistorySearch(event.target.value)}
              />
              <label>
                Від
                <input
                  aria-label="Покупки від дати"
                  type="date"
                  value={historyFrom}
                  onChange={(event) => setHistoryFrom(event.target.value)}
                />
              </label>
              <label>
                До
                <input
                  aria-label="Покупки до дати"
                  type="date"
                  value={historyTo}
                  onChange={(event) => setHistoryTo(event.target.value)}
                />
              </label>
            </div>
            {historySessions.length ? (
              historySessions.map((s) => {
                const sessionItems = data.shopping.filter(
                  (i) => i.session_id === s.id,
                );
                const sessionGroups = categories
                  .map((name) => ({
                    name,
                    items: sessionItems
                      .filter((i) => resolveCategory(i) === name)
                      .sort((a, b) => a.name.localeCompare(b.name, "uk")),
                  }))
                  .filter((g) => g.items.length > 0);
                return (
                  <div className="history-card" key={s.id}>
                    <h3>{longDate(kyivDate(new Date(s.created_at)))}</h3>
                    {sessionGroups.map((group) => (
                      <div className="history-category-group" key={group.name}>
                        <h4 className="history-category-heading">
                          {group.name}
                        </h4>
                        <ul className="history-products">
                          {group.items.map((item) => (
                            <li key={item.id}>
                              <span>{item.name}</span>
                              <time dateTime={s.created_at}>
                                {new Intl.DateTimeFormat("uk-UA", {
                                  day: "numeric",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  timeZone: "Europe/Kyiv",
                                }).format(new Date(s.created_at))}
                              </time>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                    <Button
                      className="secondary"
                      busy={pending.includes(`repeat-${s.id}`)}
                      onClick={() => void repeat(s.id)}
                    >
                      Повторити список
                    </Button>
                  </div>
                );
              })
            ) : (
              <EmptyState
                title="Історія ще попереду"
                description={
                  data.sessions.length
                    ? "За цими фільтрами покупок не знайдено."
                    : "Завершені списки залишатимуться тут."
                }
              />
            )}
          </BottomSheet>
        ) : null}
      </AnimatePresence>
    </section>
  );
}
