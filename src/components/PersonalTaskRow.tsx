import { useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check } from "lucide-react";
import type { PersonalTask } from "../lib/types";
import { spring } from "../lib/motion";
import { addDays } from "../lib/plant-care";
import { useApp } from "../hooks/AppContext";

function formatDueBadge(dueDate: string, today: string): string {
  if (dueDate === today) return "Сьогодні";
  if (dueDate === addDays(today, 1)) return "Завтра";
  if (dueDate === addDays(today, -1)) return "Вчора";
  return new Intl.DateTimeFormat("uk-UA", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${dueDate}T12:00:00Z`));
}

export function PersonalTaskRow({
  task,
  today,
  onEdit,
}: {
  task: PersonalTask;
  today: string;
  onEdit: () => void;
}) {
  const { updatePersonalTask, pending, notify } = useApp();
  const reduced = useReducedMotion();
  const [visual, setVisual] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const locked = useRef(false);
  const completed = visual ?? task.completed;
  const busy = saving || pending.includes(`personal-task-${task.id}`);
  const overdue = Boolean(task.due_date && !completed && task.due_date < today);

  return (
    <motion.div
      layout
      layoutId={`task-row-${task.id}`}
      aria-busy={busy}
      transition={spring}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      className={`shopping-row task-row ${completed ? "purchased" : ""} ${busy ? "pending" : ""}`}
    >
      <button
        className="item-body"
        aria-label={`Редагувати ${task.title}`}
        onClick={onEdit}
      >
        <span className="item-name">{task.title}</span>
        {(task.due_date || task.note) && (
          <span className="task-row-meta">
            {task.due_date && (
              <span className={`task-due-badge ${overdue ? "is-overdue" : ""}`}>
                {formatDueBadge(task.due_date, today)}
              </span>
            )}
            {task.note && <span className="task-note-preview">{task.note}</span>}
          </span>
        )}
      </button>
      <motion.button
        whileTap={{ scale: 0.92 }}
        className="check-button"
        role="checkbox"
        aria-checked={completed}
        aria-label={`${completed ? "Повернути" : "Виконано"}: ${task.title}`}
        disabled={busy}
        onClick={async () => {
          if (locked.current) return;
          locked.current = true;
          setSaving(true);
          const nextCompleted = !task.completed;
          setVisual(nextCompleted);
          if (!reduced) {
            await new Promise((resolve) => setTimeout(resolve, 160));
          }
          const ok = await updatePersonalTask(task.id, {
            completed: nextCompleted,
            completed_at: nextCompleted ? new Date().toISOString() : null,
          });
          setVisual(null);
          setSaving(false);
          locked.current = false;
          if (ok) {
            notify(
              task.completed ? "Повернуто до справ" : "Виконано",
              () =>
                void updatePersonalTask(task.id, {
                  completed: task.completed,
                  completed_at: task.completed_at,
                }),
            );
          }
        }}
      >
        <span className="check-box" aria-hidden="true">
          {completed && (
            <motion.span
              className="check-mark"
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.14 }}
            >
              <Check size={15} strokeWidth={2.6} />
            </motion.span>
          )}
        </span>
      </motion.button>
    </motion.div>
  );
}
