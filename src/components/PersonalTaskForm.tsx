import { useState, type FormEvent } from "react";
import { Lock } from "lucide-react";
import { useApp } from "../hooks/AppContext";
import type { PersonalTask } from "../lib/types";
import { BottomSheet, Button, ConfirmDelete, Field } from "./ui";

export function PersonalTaskForm({
  task,
  onClose,
}: {
  task?: PersonalTask;
  onClose: () => void;
}) {
  const { addPersonalTask, updatePersonalTask, removePersonalTask, pending } =
    useApp();
  const [error, setError] = useState("");
  const pendingKey = task ? `personal-task-${task.id}` : "add-personal-task";
  const busy = pending.includes(pendingKey);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const title = String(f.get("title") ?? "").trim();
    const dueDateRaw = String(f.get("due_date") ?? "").trim();
    const note = String(f.get("note") ?? "").trim();

    if (!title) {
      setError("Додайте назву справи.");
      return;
    }
    if (title.length > 200) {
      setError("Назва має містити не більше 200 символів.");
      return;
    }
    if (note.length > 1000) {
      setError("Примітка має містити не більше 1000 символів.");
      return;
    }

    const ok = task
      ? await updatePersonalTask(
          task.id,
          { title, due_date: dueDateRaw || null, note },
          "Справу оновлено",
        )
      : await addPersonalTask({
          title,
          due_date: dueDateRaw || null,
          note,
        });
    if (ok) onClose();
  };

  return (
    <BottomSheet
      title={task ? "Редагувати справу" : "Нова справа"}
      onClose={onClose}
    >
      <form className="form is-entry-sheet" onSubmit={submit}>
        <Field label="Що потрібно зробити">
          <input
            data-autofocus
            name="title"
            required
            maxLength={200}
            defaultValue={task?.title ?? ""}
            placeholder="Наприклад, записатися до лікаря"
          />
        </Field>
        <Field label="Дата · необов’язково">
          <input
            name="due_date"
            type="date"
            defaultValue={task?.due_date ?? ""}
          />
        </Field>
        <Field label="Примітка · необов’язково">
          <textarea
            name="note"
            rows={3}
            maxLength={1000}
            defaultValue={task?.note ?? ""}
            placeholder="Деталі, адреса або нагадування для себе"
          />
        </Field>
        <p className="task-privacy-hint">
          <Lock size={13} aria-hidden="true" />
          <span>Бачите тільки ви — партнер не має доступу.</span>
        </p>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="sheet-actions">
          <Button type="submit" busy={busy}>
            {task ? "Зберегти" : "Додати справу"}
          </Button>
          {task && (
            <ConfirmDelete
              busy={busy}
              onConfirm={async () => {
                if (await removePersonalTask(task.id)) onClose();
              }}
            />
          )}
        </div>
      </form>
    </BottomSheet>
  );
}
