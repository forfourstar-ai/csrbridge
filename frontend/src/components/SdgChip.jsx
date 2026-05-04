import React, { useEffect, useState } from "react";
import api from "../lib/api";

let _cache = null;
export async function loadSdgGoals() {
  if (_cache) return _cache;
  try {
    const { data } = await api.get("/onboarding/sdg-goals");
    _cache = data;
    return data;
  } catch { return []; }
}

/**
 * Renders an SDG goal as a small/medium colored chip with the goal number + (optional) title.
 * Pass either `goalId` ("sdg-4") or a full goal object via `goal`.
 */
export default function SdgChip({ goalId, goal, size = "sm", showTitle = true, className = "" }) {
  const [resolved, setResolved] = useState(goal || null);
  useEffect(() => {
    if (goal) { setResolved(goal); return; }
    if (!goalId) return;
    let alive = true;
    loadSdgGoals().then((list) => {
      if (alive) setResolved(list.find((g) => g.id === goalId) || null);
    });
    return () => { alive = false; };
  }, [goalId, goal]);

  if (!resolved) return null;
  const padding = size === "lg" ? "px-2 py-1" : size === "md" ? "px-1.5 py-0.5" : "px-1.5 py-0.5";
  const numCls = size === "lg" ? "text-sm" : size === "md" ? "text-[11px]" : "text-[10px]";
  const titleCls = size === "lg" ? "text-xs" : "text-[10px]";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded ${padding} font-semibold ${className}`}
      style={{ backgroundColor: resolved.color, color: "white" }}
      title={`SDG ${resolved.number}: ${resolved.title}`}
      data-testid={`sdg-chip-${resolved.id}`}
    >
      <span className={`font-mono ${numCls}`}>{String(resolved.number).padStart(2, "0")}</span>
      {showTitle && <span className={`${titleCls} font-heading uppercase tracking-wide truncate`}>{resolved.title}</span>}
    </span>
  );
}

/** Compact strip of SDG chips */
export function SdgChipRow({ goalIds = [], size = "sm", showTitle = false, max = 4, className = "" }) {
  if (!goalIds.length) return null;
  const list = goalIds.slice(0, max);
  return (
    <div className={`flex flex-wrap gap-1 ${className}`} data-testid="sdg-chip-row">
      {list.map((id) => <SdgChip key={id} goalId={id} size={size} showTitle={showTitle} />)}
      {goalIds.length > max && <span className="text-[10px] text-[#718096] self-center">+{goalIds.length - max}</span>}
    </div>
  );
}
