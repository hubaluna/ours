import { useRef, useState, type ReactNode, type TouchEvent } from "react";

const THRESHOLD = 72;
const MAX_OFFSET = 104;

export function SwipeRow({
  children,
  onSwipeRight,
  onSwipeLeft,
  rightLabel,
  leftLabel,
  rightIcon,
  leftIcon,
  rightTone = "positive",
  leftTone = "danger",
  className = "",
}: {
  children: ReactNode;
  onSwipeRight?: () => void;
  onSwipeLeft?: () => void;
  rightLabel?: string;
  leftLabel?: string;
  rightIcon?: ReactNode;
  leftIcon?: ReactNode;
  rightTone?: "positive" | "accent";
  leftTone?: "danger";
  className?: string;
}) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number; lock: "none" | "x" | "y" } | null>(
    null,
  );

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    startRef.current = { x: t.clientX, y: t.clientY, lock: "none" };
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const st = startRef.current;
    if (!st || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - st.x;
    const dy = t.clientY - st.y;

    if (st.lock === "none") {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        st.lock = "y";
        return;
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        st.lock = "x";
        setDragging(true);
      } else {
        return;
      }
    }
    if (st.lock !== "x") return;

    if (dx > 0 && !onSwipeRight) {
      setOffset(0);
      return;
    }
    if (dx < 0 && !onSwipeLeft) {
      setOffset(0);
      return;
    }
    const clamped = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, dx));
    setOffset(clamped);
  };

  const finish = () => {
    const current = offset;
    startRef.current = null;
    setDragging(false);
    setOffset(0);
    if (current >= THRESHOLD && onSwipeRight) {
      onSwipeRight();
    } else if (current <= -THRESHOLD && onSwipeLeft) {
      onSwipeLeft();
    }
  };

  const armedRight = offset >= THRESHOLD;
  const armedLeft = offset <= -THRESHOLD;

  return (
    <div
      className={`swipe-row${dragging ? " is-dragging" : ""}${className ? ` ${className}` : ""}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={finish}
      onTouchCancel={finish}
    >
      {offset > 6 && onSwipeRight && (
        <div
          className={`swipe-row-bg is-right is-${rightTone}${armedRight ? " is-armed" : ""}`}
          aria-hidden="true"
        >
          {rightIcon}
          {rightLabel && <span>{rightLabel}</span>}
        </div>
      )}
      {offset < -6 && onSwipeLeft && (
        <div
          className={`swipe-row-bg is-left is-${leftTone}${armedLeft ? " is-armed" : ""}`}
          aria-hidden="true"
        >
          {leftLabel && <span>{leftLabel}</span>}
          {leftIcon}
        </div>
      )}
      <div
        className="swipe-row-content"
        style={{
          transform: offset ? `translate3d(${offset}px, 0, 0)` : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
}
