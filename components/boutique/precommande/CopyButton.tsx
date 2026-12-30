"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";

/** Navigateurs intégrés aux messageries : l'API moderne y est souvent bloquée. */
function legacyCopy(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.cssText = "position:fixed;top:0;opacity:0;font-size:16px";
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  return ok;
}

/** Copie un texte ; si le navigateur refuse, le texte reste sélectionnable à côté. */
export function CopyButton({ text, label, name }: { text: string; label: string; name?: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  return (
    <Button
      type="button"
      variant="outline"
      className="h-11 shrink-0 rounded-md px-4"
      aria-label={name ? `${label} ${name}` : undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setState("done");
        } catch {
          setState(legacyCopy(text) ? "done" : "failed");
        }
        setTimeout(() => setState("idle"), 2500);
      }}
    >
      {state === "done" ? <Check aria-hidden /> : <Copy aria-hidden />}
      <span aria-live="polite">
        {state === "done" ? "Copié" : state === "failed" ? "Copie impossible" : label}
      </span>
    </Button>
  );
}
