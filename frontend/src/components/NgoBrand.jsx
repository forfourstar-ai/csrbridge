import React from "react";
import { ExternalLink } from "lucide-react";

/**
 * Renders an NGO's logo (or initials monogram) + name as a hyperlink to their website.
 * Sizes: "sm" (compact card), "md" (default), "lg" (detail page).
 */
export default function NgoBrand({ name, website, logoUrl, size = "md", className = "", testId }) {
  const sz = size === "sm" ? { avatar: "h-6 w-6 text-[9px]", text: "text-xs", icon: "w-3 h-3" }
    : size === "lg" ? { avatar: "h-12 w-12 text-sm", text: "text-lg", icon: "w-4 h-4" }
    : { avatar: "h-8 w-8 text-[10px]", text: "text-sm", icon: "w-3.5 h-3.5" };
  const initials = (name || "?")
    .replace(/[^A-Za-z ]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((w) => w[0].toUpperCase())
    .join("");

  const logo = (
    <div className={`${sz.avatar} rounded-md bg-[#F9F9F7] border border-[#E2E8F0] flex-shrink-0 flex items-center justify-center overflow-hidden`}>
      {logoUrl ? (
        <img src={logoUrl} alt={`${name} logo`} className="w-full h-full object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
      ) : (
        <span className="font-heading font-bold text-[#2B4C3B] tracking-wider">{initials}</span>
      )}
    </div>
  );

  const label = (
    <span className={`${sz.text} font-semibold text-[#1A231E] truncate`}>{name}</span>
  );

  if (website) {
    return (
      <a
        href={website}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className={`inline-flex items-center gap-2 group hover:text-[#2B4C3B] transition-colors ${className}`}
        data-testid={testId || "ngo-brand-link"}
        title={`Visit ${name} website`}
      >
        {logo}
        <span className="inline-flex items-center gap-1 min-w-0">
          {label}
          <ExternalLink className={`${sz.icon} text-[#8FB9A8] group-hover:text-[#2B4C3B] opacity-60 group-hover:opacity-100 flex-shrink-0`} />
        </span>
      </a>
    );
  }
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      {logo}
      {label}
    </span>
  );
}
