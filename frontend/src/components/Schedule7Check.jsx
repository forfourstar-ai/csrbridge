import React, { useEffect, useState } from "react";
import api from "../lib/api";
import { Badge } from "./ui/badge";
import { ShieldCheck, AlertTriangle, Sparkles } from "lucide-react";

/** Auto-runs Schedule VII check on mount; shows verified eligibility badge + matched category. */
export default function Schedule7Check({ projectId }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get(`/schedule7/check/${projectId}`).then(({ data }) => setData(data)).catch(() => {});
  }, [projectId]);

  if (!data) return null;
  const ok = data.eligible && data.confidence >= 0.55;

  return (
    <div className={`rounded-md border p-4 ${ok ? "bg-[#E8F3EE] border-[#1F7A54]/25" : "bg-[#FEF3C7] border-[#F59E0B]/30"}`} data-testid="schedule7-panel">
      <div className="flex items-start gap-3">
        {ok ? (
          <ShieldCheck className="w-5 h-5 text-[#1F7A54] flex-shrink-0 mt-0.5" />
        ) : (
          <AlertTriangle className="w-5 h-5 text-[#92400E] flex-shrink-0 mt-0.5" />
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-heading font-semibold text-[#1A231E]">
              {ok ? "Schedule VII eligible" : "Review eligibility"}
            </span>
            {data.category_id && (
              <Badge className="bg-white border border-[#E2E8F0] text-[#2B4C3B] text-[10px] uppercase tracking-wider font-mono">
                {data.category_id.toUpperCase()}
              </Badge>
            )}
            <Badge className={`${ok ? "bg-white text-[#1F7A54] border border-[#1F7A54]/30" : "bg-white text-[#92400E] border border-[#F59E0B]/30"} text-[10px]`}>
              {Math.round((data.confidence || 0) * 100)}% confidence
            </Badge>
            {data.method && data.method.includes("ai") && (
              <Badge className="bg-[#EFF6FF] text-[#1E40AF] border-0 text-[10px]"><Sparkles className="w-3 h-3 mr-0.5" />AI-verified</Badge>
            )}
          </div>
          {data.category_title && (
            <p className="text-xs text-[#4A5550] mt-1 leading-relaxed">{data.category_title}</p>
          )}
          {data.rationale && (
            <p className="text-[11px] text-[#4A5550] mt-1 italic">“{data.rationale}”</p>
          )}
          {data.matched_keywords && data.matched_keywords.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {data.matched_keywords.slice(0, 6).map((kw) => (
                <span key={kw} className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-[#E2E8F0] text-[#4A5550]">{kw}</span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
