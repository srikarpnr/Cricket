import { useRef } from 'react';
import { motion } from 'motion/react';

// WAI-ARIA tabs: arrow keys move between tabs, Home/End jump to the ends.
export default function Tabs({ tabs, active, onChange, label }) {
  const refs = useRef({});

  function onKeyDown(e) {
    const keys = tabs.map(([key]) => key);
    const i = keys.indexOf(active);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: keys.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const key = keys[(next + keys.length) % keys.length];
    onChange(key);
    refs.current[key]?.focus();
  }

  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map(([key, text]) => (
        <button
          key={key}
          ref={(el) => { refs.current[key] = el; }}
          type="button"
          role="tab"
          id={`tab-${key}`}
          aria-selected={active === key}
          aria-controls={`panel-${key}`}
          tabIndex={active === key ? 0 : -1}
          className="tab"
          onClick={() => onChange(key)}
        >
          {text}
          {active === key && <motion.span layoutId="tab-underline" className="tab-underline" transition={{ type: 'spring', stiffness: 480, damping: 36 }} />}
        </button>
      ))}
    </div>
  );
}
