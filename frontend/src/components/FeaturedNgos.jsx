import React, { useEffect, useState } from "react";
import api from "../lib/api";
import StarRating from "./StarRating";
import { BadgeCheck, ExternalLink } from "lucide-react";

export default function FeaturedNgos() {
  const [ngos, setNgos] = useState([]);

  useEffect(() => {
    api.get("/public/featured-ngos").then(({ data }) => setNgos(data)).catch(() => {});
  }, []);

  if (!ngos.length) return null;

  // Duplicate the list so the marquee can loop seamlessly
  const loop = [...ngos, ...ngos];

  const initialsOf = (name) =>
    (name || "?")
      .replace(/[^A-Za-z ]/g, "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((w) => w[0].toUpperCase())
      .join("");

  return (
    <section className="relative py-16 border-y border-[#E2E8F0] bg-white overflow-hidden" data-testid="featured-ngos-strip">
      <div className="max-w-7xl mx-auto px-6 lg:px-8 flex items-center justify-between flex-wrap gap-3 mb-8">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8FB9A8]">Trusted by verified NGOs</div>
          <h2 className="mt-2 text-2xl sm:text-3xl font-heading font-semibold text-[#1A231E] tracking-tight">Featured NGOs on the bridge</h2>
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1F7A54] bg-[#E8F3EE] border border-[#1F7A54]/20 rounded-full px-3 py-1">
          <BadgeCheck className="w-3.5 h-3.5" /> CA-reviewed · statutory docs on file
        </div>
      </div>

      {/* Marquee rail */}
      <div className="relative">
        <div
          className="flex gap-5 whitespace-nowrap"
          style={{ animation: "csrb-marquee 40s linear infinite", width: "max-content" }}
        >
          {loop.map((n, i) => (
            <a
              key={`${n.user_id}-${i}`}
              href={n.website || "#"}
              target={n.website ? "_blank" : undefined}
              rel="noopener noreferrer"
              data-testid={`featured-ngo-${n.user_id}-${i}`}
              className="group flex items-center gap-4 w-[360px] shrink-0 bg-[#F9F9F7] border border-[#E2E8F0] rounded-lg p-4 hover:border-[#2B4C3B] hover:bg-white hover:shadow-md transition-all duration-200"
              title={`Visit ${n.org_name}`}
            >
              <div className="h-14 w-14 rounded-md bg-white border border-[#E2E8F0] flex-shrink-0 flex items-center justify-center overflow-hidden">
                {n.logo_url ? (
                  <img
                    src={n.logo_url}
                    alt={`${n.org_name} logo`}
                    className="w-full h-full object-contain"
                    onError={(e) => { e.currentTarget.style.display = "none"; }}
                  />
                ) : (
                  <span className="font-heading font-bold text-sm text-[#2B4C3B] tracking-wider">{initialsOf(n.org_name)}</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <div className="font-heading font-semibold text-[#1A231E] text-sm truncate group-hover:text-[#2B4C3B] transition-colors">{n.org_name}</div>
                  <ExternalLink className="w-3 h-3 text-[#8FB9A8] group-hover:text-[#2B4C3B] opacity-70 flex-shrink-0" />
                </div>
                {n.star_rating > 0 && (
                  <div className="mt-0.5"><StarRating rating={n.star_rating} size="sm" /></div>
                )}
                {n.address && <div className="text-[11px] text-[#718096] truncate">{n.address}</div>}
                {n.tag && <div className="text-[11px] text-[#4A5550] mt-1 whitespace-normal line-clamp-2">{n.tag}</div>}
              </div>
            </a>
          ))}
        </div>

        {/* Edge fades */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-20 bg-gradient-to-r from-white to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-20 bg-gradient-to-l from-white to-transparent" />
      </div>

      <style>{`
        @keyframes csrb-marquee {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        @media (prefers-reduced-motion: reduce) {
          [data-testid="featured-ngos-strip"] > div > div {
            animation: none !important;
          }
        }
      `}</style>
    </section>
  );
}
