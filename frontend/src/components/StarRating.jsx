import React from "react";
import { Star } from "lucide-react";

/**
 * Star rating display (1-4 stars). Professional filled SVG stars.
 * Unfilled stars are shown muted.
 */
export default function StarRating({ rating = 0, max = 4, size = "md", showLabel = false, className = "" }) {
  const dim = size === "sm" ? 12 : size === "lg" ? 20 : 14;
  const stars = Array.from({ length: max }, (_, i) => i < rating);

  if (!rating) return null;

  return (
    <span className={`inline-flex items-center gap-0.5 ${className}`} data-testid="star-rating" aria-label={`Impact rating ${rating} out of ${max}`}>
      {stars.map((filled, i) => (
        <Star
          key={i}
          width={dim}
          height={dim}
          fill={filled ? "#F59E0B" : "transparent"}
          stroke={filled ? "#F59E0B" : "#CBD5E0"}
          strokeWidth={1.8}
        />
      ))}
      {showLabel && (
        <span className="ml-1 text-[11px] font-semibold text-[#4A5550]">
          {rating}.0
          <span className="text-[#8FB9A8]">/{max}</span>
        </span>
      )}
    </span>
  );
}
