import { useEffect, useRef, useState } from "react";
import "./FloatingChatbotButton.css";

const CHATBOT_URL = "https://chatgpt.com/g/g-6a62b9836ff48191acad37b7641af69b-setu-sales-guide-assistant";
const CHATBOT_LOGO = "/chatbot.jfif";
const DRAG_THRESHOLD = 6;

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function FloatingChatbotButton() {
  const buttonRef = useRef(null);
  const dragStateRef = useRef(null);
  const draggedRef = useRef(false);
  const [position, setPosition] = useState(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    const clampToViewport = () => {
      setPosition((prev) => {
        if (!prev || !buttonRef.current) return prev;
        const { width, height } = buttonRef.current.getBoundingClientRect();
        return {
          left: clamp(prev.left, 0, Math.max(0, window.innerWidth - width)),
          top: clamp(prev.top, 0, Math.max(0, window.innerHeight - height))
        };
      });
    };
    window.addEventListener("resize", clampToViewport);
    return () => window.removeEventListener("resize", clampToViewport);
  }, []);

  const handlePointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    const rect = buttonRef.current.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      startX: event.clientX,
      startY: event.clientY
    };
    draggedRef.current = false;
    buttonRef.current.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - dragState.startX;
    const deltaY = event.clientY - dragState.startY;
    if (!draggedRef.current && Math.hypot(deltaX, deltaY) > DRAG_THRESHOLD) {
      draggedRef.current = true;
      setIsDragging(true);
    }
    if (!draggedRef.current) return;

    const { width, height } = buttonRef.current.getBoundingClientRect();
    const nextLeft = clamp(event.clientX - dragState.offsetX, 0, Math.max(0, window.innerWidth - width));
    const nextTop = clamp(event.clientY - dragState.offsetY, 0, Math.max(0, window.innerHeight - height));
    setPosition({ left: nextLeft, top: nextTop });
  };

  const endDrag = (event) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    if (buttonRef.current.hasPointerCapture(event.pointerId)) {
      buttonRef.current.releasePointerCapture(event.pointerId);
    }
    dragStateRef.current = null;
    setIsDragging(false);
  };

  const handleClick = (event) => {
    if (draggedRef.current) {
      event.preventDefault();
      draggedRef.current = false;
    }
  };

  const style = position
    ? { left: `${position.left}px`, top: `${position.top}px`, right: "auto", bottom: "auto" }
    : undefined;

  return (
    <a
      ref={buttonRef}
      className={`floating-chatbot-button${isDragging ? " dragging" : ""}`}
      style={style}
      href={CHATBOT_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Open Setu Sales Guide Assistant. Drag to reposition."
      title="Setu Sales Guide Assistant (drag to move)"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClick={handleClick}
    >
      <img src={CHATBOT_LOGO} alt="" aria-hidden="true" draggable={false} />
      {/* The logo's smiling eyes are redrawn on top (over a feathered dark patch) so they can blink. */}
      <svg className="floating-chatbot-eyes" viewBox="0 0 1254 1254" aria-hidden="true">
        <defs>
          <radialGradient id="chatbot-eye-patch">
            <stop offset="0%" stopColor="#040302" stopOpacity="1" />
            <stop offset="72%" stopColor="#040302" stopOpacity="1" />
            <stop offset="100%" stopColor="#040302" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="chatbot-eye-gold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fff1bd" />
            <stop offset="100%" stopColor="#f3c862" />
          </linearGradient>
        </defs>
        <ellipse cx="520" cy="552" rx="92" ry="66" fill="url(#chatbot-eye-patch)" />
        <ellipse cx="729" cy="552" rx="92" ry="66" fill="url(#chatbot-eye-patch)" />
        <path
          className="floating-chatbot-eye"
          style={{ transformOrigin: "520px 578px" }}
          d="M468 578 A52 52 0 0 1 572 578"
          fill="none"
          stroke="url(#chatbot-eye-gold)"
          strokeWidth="26"
          strokeLinecap="round"
        />
        <path
          className="floating-chatbot-eye"
          style={{ transformOrigin: "729px 578px" }}
          d="M677 578 A52 52 0 0 1 781 578"
          fill="none"
          stroke="url(#chatbot-eye-gold)"
          strokeWidth="26"
          strokeLinecap="round"
        />
      </svg>
      <span className="floating-chatbot-wave" aria-hidden="true">
        <span className="floating-chatbot-wave-hand">👋</span>
      </span>
    </a>
  );
}

export default FloatingChatbotButton;
