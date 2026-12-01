import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

const ThemeContext = createContext(undefined);

const STORAGE_KEY = 'anmol_theme';
const TRANSITION_DURATION_MS = 680;
const TRANSITION_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

function applyThemeToDocument(nextTheme) {
  const root = document.documentElement;
  if (nextTheme === 'dark') {
    root.classList.add('dark');
    root.setAttribute('data-theme', 'dark');
  } else {
    root.classList.remove('dark');
    root.setAttribute('data-theme', 'light');
  }
}

export const ThemeProvider = ({ children }) => {
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore storage errors
    }
    return 'light';
  });

  const transitioningRef = useRef(false);

  useEffect(() => {
    applyThemeToDocument(theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const toggleTheme = () => {
    if (transitioningRef.current) return;

    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || typeof document === 'undefined') {
      setTheme(nextTheme);
      return;
    }

    const endRadius = Math.hypot(window.innerWidth, window.innerHeight);

    // Primary: Native View Transitions API with top-left circular reveal
    if (typeof document.startViewTransition === 'function') {
      transitioningRef.current = true;
      let transition;
      try {
        transition = document.startViewTransition(() => {
          flushSync(() => {
            setTheme(nextTheme);
          });
          applyThemeToDocument(nextTheme);
        });
      } catch {
        transitioningRef.current = false;
        setTheme(nextTheme);
        return;
      }

      transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                'circle(0px at 0px 0px)',
                `circle(${endRadius}px at 0px 0px)`,
              ],
            },
            {
              duration: TRANSITION_DURATION_MS,
              easing: TRANSITION_EASING,
              pseudoElement: '::view-transition-new(root)',
            },
          );
        })
        .catch(() => {});

      transition.finished
        .catch(() => {})
        .finally(() => {
          transitioningRef.current = false;
        });
      return;
    }

    // Fallback: Performant CSS clip-path circular overlay for browsers without View Transitions API
    transitioningRef.current = true;
    const overlay = document.createElement('div');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.style.position = 'fixed';
    overlay.style.inset = '0';
    overlay.style.zIndex = '99999';
    overlay.style.pointerEvents = 'none';
    overlay.style.backgroundColor = nextTheme === 'dark' ? '#0f1115' : '#FDF7EC';
    overlay.style.clipPath = 'circle(0px at 0px 0px)';
    document.body.appendChild(overlay);

    const expand = overlay.animate(
      [
        { clipPath: 'circle(0px at 0px 0px)' },
        { clipPath: `circle(${endRadius}px at 0px 0px)` },
      ],
      { duration: 360, easing: TRANSITION_EASING, fill: 'forwards' },
    );

    expand.finished
      .then(() => {
        flushSync(() => {
          setTheme(nextTheme);
        });
        applyThemeToDocument(nextTheme);
        const fade = overlay.animate(
          [{ opacity: 1 }, { opacity: 0 }],
          { duration: 300, easing: 'ease-out', fill: 'forwards' },
        );
        return fade.finished;
      })
      .catch(() => {
        setTheme(nextTheme);
      })
      .finally(() => {
        overlay.remove();
        transitioningRef.current = false;
      });
  };

  return (
    <ThemeContext.Provider value={{ theme, isDark: theme === 'dark', setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within ThemeProvider');
  return context;
};
