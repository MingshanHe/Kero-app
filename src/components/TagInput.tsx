import { useState } from "react";

interface Props {
  values: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}

/** Chips + free text; Enter or comma adds, Backspace removes the last chip. */
export function TagInput({ values, onChange, placeholder }: Props) {
  const [input, setInput] = useState("");
  const add = () => {
    const parts = input
      .split(/[,，、]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .filter((s) => !values.includes(s));
    if (parts.length) onChange([...values, ...parts]);
    setInput("");
  };
  return (
    <div className="tag-editor">
      {values.map((v) => (
        <span key={v} className="chip">
          {v}
          <button type="button" onClick={() => onChange(values.filter((x) => x !== v))}>
            ×
          </button>
        </span>
      ))}
      <input
        value={input}
        placeholder={placeholder}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          } else if (e.key === "Backspace" && !input && values.length) onChange(values.slice(0, -1));
        }}
        onBlur={add}
      />
    </div>
  );
}
