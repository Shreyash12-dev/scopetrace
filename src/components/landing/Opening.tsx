"use client";

import { useEffect, useRef } from "react";
import { Check, ChevronsRight, MessageSquareText } from "lucide-react";
import styles from "./Opening.module.css";

const seen = "scopetrace:intro:v1";

export function Opening() {
  const ref = useRef<HTMLDialogElement>(null);
  const dismissedRef = useRef(false);
  useEffect(() => {
    const dialog = ref.current;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    if (!dialog || motion.matches || location.hash || window.scrollY > 0) return;
    try {
      if (sessionStorage.getItem(seen)) return;
    } catch { /* Storage can be disabled. */ }

    if (!dialog.open) dialog.showModal();
    const finish = () => {
      dismissedRef.current = true;
      if (dialog.open) dialog.close();
    };
    const timer = window.setTimeout(finish, 3400);
    motion.addEventListener("change", finish);
    return () => {
      clearTimeout(timer);
      motion.removeEventListener("change", finish);
      // Do not mark seen on React Strict Mode unmount cleanup before the user viewed/dismissed it.
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog ref={ref} className={styles.opening} aria-label="Welcome to ScopeTrace"
      onCancel={() => { dismissedRef.current = true; }}
      onClose={e => {
        if (e.currentTarget.open || !dismissedRef.current) return;
        try { sessionStorage.setItem(seen, "1"); } catch { /* Session only. */ }
      }}
      onAnimationEnd={e => {
        if (e.target === e.currentTarget) {
          dismissedRef.current = true;
          if (e.currentTarget.open) e.currentTarget.close();
        }
      }}>
      <div className={styles.center}>
        <div className={styles.stage} aria-hidden="true">
          <div className={styles.sheet}>
            <div className={styles.message}><MessageSquareText size={22}/>Client message</div>
            <div className={styles.brief}>
              <b>Project brief</b>
              {[1,2,3].map(n => <span key={n}><Check size={16} strokeWidth={3}/></span>)}
            </div>
          </div>
        </div>
        <div className={styles.brand}>Scope<span>Trace</span></div>
        <div className={styles.line} aria-hidden="true"/>
      </div>
      <button className={styles.skip} onClick={() => { dismissedRef.current = true; ref.current?.close(); }}>Skip intro <ChevronsRight size={16}/></button>
    </dialog>
  );
}
