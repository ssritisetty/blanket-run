interface WinterSceneProps {
  compact?: boolean;
}

/**
 * Animated winter motion-graphic scene depicting:
 * - Snowfall under a moonlit winter city skyline with glowing shelter windows
 * - A sleeping unhoused person resting on a frosty bench beneath a streetlamp
 * - A volunteer gently draping a warm amber-crimson blanket over them as warmth rises
 */
export function WinterScene({ compact = false }: WinterSceneProps) {
  return (
    <div className={`winter-scene ${compact ? 'compact' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 640 320" className="winter-scene-svg" role="presentation">
        <defs>
          <linearGradient id="ws-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#071122" />
            <stop offset="60%" stopColor="#0d1f3a" />
            <stop offset="100%" stopColor="#142d4c" />
          </linearGradient>

          <radialGradient id="ws-aurora" cx="50%" cy="22%" r="60%">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.24" />
            <stop offset="55%" stopColor="#2dd4bf" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#0d1f3a" stopOpacity="0" />
          </radialGradient>

          <radialGradient id="ws-lamp-glow" cx="50%" cy="30%" r="55%">
            <stop offset="0%" stopColor="#fde68a" stopOpacity="0.52" />
            <stop offset="45%" stopColor="#f59e0b" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>

          <radialGradient id="ws-warmth" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fb923c" stopOpacity="0.55" />
            <stop offset="55%" stopColor="#f59e0b" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>

          <linearGradient id="ws-blanket-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fbbf24" />
            <stop offset="55%" stopColor="#f97316" />
            <stop offset="100%" stopColor="#dc2626" />
          </linearGradient>

          <linearGradient id="ws-snow-ground" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#dbeafe" />
            <stop offset="100%" stopColor="#93c5fd" />
          </linearGradient>
        </defs>

        {/* Night Sky + Aurora */}
        <rect width="640" height="320" rx="20" fill="url(#ws-sky)" />
        <rect width="640" height="240" fill="url(#ws-aurora)" />

        {/* Twinkling Stars */}
        <g className="ws-stars">
          <circle cx="72" cy="46" r="1.8" fill="#e0f2fe" className="ws-twinkle-1" />
          <circle cx="145" cy="30" r="1.4" fill="#bae6fd" className="ws-twinkle-2" />
          <circle cx="230" cy="64" r="1.7" fill="#fef3c7" className="ws-twinkle-3" />
          <circle cx="330" cy="34" r="1.5" fill="#e0f2fe" className="ws-twinkle-1" />
          <circle cx="422" cy="54" r="2" fill="#bae6fd" className="ws-twinkle-2" />
          <circle cx="488" cy="28" r="1.5" fill="#fef3c7" className="ws-twinkle-3" />
          <circle cx="584" cy="70" r="1.6" fill="#e0f2fe" className="ws-twinkle-1" />
        </g>

        {/* Crescent Moon */}
        <g transform="translate(538, 56)">
          <circle cx="0" cy="0" r="22" fill="#fef3c7" opacity="0.14" />
          <path
            d="M4 -16A16 16 0 1 0 18 8A13 13 0 1 1 4 -16Z"
            fill="#fef3c7"
          />
        </g>

        {/* Distant Winter City Skyline + Warm Shelter Windows */}
        <g opacity="0.92">
          <path
            d="M0 246 L0 165 L48 165 L48 135 L108 135 L108 182 L152 182 L152 122 L220 122 L220 170 L276 170 L276 144 L344 144 L344 185 L408 185 L408 132 L478 132 L478 175 L540 175 L540 148 L602 148 L602 178 L640 178 L640 246 Z"
            fill="#0b182c"
          />
          {/* Glowing Shelter Windows */}
          <g fill="#fbbf24" opacity="0.72">
            <rect x="64" y="152" width="10" height="12" rx="1.5" />
            <rect x="82" y="152" width="10" height="12" rx="1.5" />
            <rect x="64" y="174" width="10" height="12" rx="1.5" opacity="0.45" />
            <rect x="168" y="138" width="11" height="14" rx="1.5" />
            <rect x="188" y="138" width="11" height="14" rx="1.5" />
            <rect x="168" y="162" width="11" height="14" rx="1.5" />
            <rect x="292" y="160" width="9" height="11" rx="1.5" opacity="0.6" />
            <rect x="310" y="160" width="9" height="11" rx="1.5" />
            <rect x="424" y="148" width="11" height="13" rx="1.5" />
            <rect x="444" y="148" width="11" height="13" rx="1.5" opacity="0.55" />
            <rect x="556" y="164" width="10" height="12" rx="1.5" />
          </g>
        </g>

        {/* Animated Delivery Route Arc in Sky */}
        <path
          d="M 85 135 Q 250 58 430 132"
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2"
          strokeDasharray="6 6"
          opacity="0.45"
        />
        <circle r="4" fill="#fbbf24">
          <animateMotion
            dur="4.5s"
            repeatCount="indefinite"
            path="M 85 135 Q 250 58 430 132"
          />
        </circle>

        {/* Snowy Ground */}
        <path
          d="M0 245 Q160 232 320 244 T640 240 L640 320 L0 320 Z"
          fill="url(#ws-snow-ground)"
          opacity="0.92"
        />
        <path
          d="M0 258 Q190 246 360 258 T640 254 L640 320 L0 320 Z"
          fill="#eff6ff"
          opacity="0.96"
        />

        {/* Streetlamp + Warm Light Cone */}
        <ellipse cx="268" cy="186" rx="145" ry="118" fill="url(#ws-lamp-glow)" />
        <polygon points="212,102 326,102 396,262 142,262" fill="#fde68a" opacity="0.09" />
        <g transform="translate(210, 88)">
          <rect x="0" y="14" width="6" height="162" rx="3" fill="#334155" />
          <path d="M3 16 Q3 2 24 2 L46 2" fill="none" stroke="#334155" strokeWidth="5" strokeLinecap="round" />
          <path d="M40 2 L54 2 L51 12 L43 12 Z" fill="#1e293b" />
          <ellipse cx="47" cy="13" rx="8" ry="5" fill="#fef08a" />
        </g>

        {/* Winter Bench */}
        <g transform="translate(244, 212)">
          <rect x="12" y="34" width="7" height="22" rx="2" fill="#334155" />
          <rect x="140" y="34" width="7" height="22" rx="2" fill="#334155" />
          <rect x="0" y="12" width="160" height="8" rx="3" fill="#475569" />
          <rect x="0" y="25" width="160" height="10" rx="3" fill="#64748b" />
          {/* Snow dusting on bench edge */}
          <path d="M2 12 Q45 8 85 12 T158 12" stroke="#f8fafc" strokeWidth="3" fill="none" strokeLinecap="round" />
        </g>

        {/* Warmth Aura radiating around the sleeping person */}
        <ellipse cx="322" cy="224" rx="74" ry="44" fill="url(#ws-warmth)" className="ws-warmth-pulse" />

        {/* Sleeping Homeless Person curled warmly on the bench */}
        <g transform="translate(254, 198)">
          {/* Head & Knit Beanie */}
          <circle cx="28" cy="24" r="11" fill="#cbd5e1" />
          <path d="M17 22 C18 11, 37 11, 38 22 Z" fill="#3b82f6" />
          <circle cx="27" cy="12" r="3" fill="#e0f2fe" />
          {/* Body silhouette before blanket */}
          <path
            d="M36 27 C52 21, 92 22, 114 31 C124 35, 126 42, 115 44 L36 44 Z"
            fill="#475569"
          />

          {/* Animated Cozy Blanket draping gently over the sleeping person */}
          <g className="ws-blanket-drape">
            <path
              d="M34 24 C56 17, 98 18, 122 29 C130 33, 132 45, 121 46 L35 46 C29 46, 28 29, 34 24 Z"
              fill="url(#ws-blanket-grad)"
            />
            {/* Blanket weave stripes */}
            <path
              d="M44 28 Q78 24 114 32 M44 37 Q78 34 116 40"
              stroke="#fff7ed"
              strokeWidth="2.2"
              strokeLinecap="round"
              fill="none"
              opacity="0.72"
            />
          </g>

          {/* Sleepy Zzz floating upward */}
          <g fill="#bae6fd" fontWeight="700" fontFamily="Plus Jakarta Sans, sans-serif">
            <text x="10" y="6" fontSize="11" className="ws-zzz-1">z</text>
            <text x="18" y="-4" fontSize="13" className="ws-zzz-2">z</text>
            <text x="27" y="-14" fontSize="15" className="ws-zzz-3">Z</text>
          </g>
        </g>

        {/* Caring Volunteer bending gently forward to tuck in the blanket */}
        <g transform="translate(382, 152)">
          <g className="ws-volunteer-lean">
            {/* Legs / Boots */}
            <path d="M24 72 L18 106 M36 72 L40 106" stroke="#1e293b" strokeWidth="9" strokeLinecap="round" />
            <ellipse cx="15" cy="107" rx="8" ry="4" fill="#0f172a" />
            <ellipse cx="42" cy="107" rx="8" ry="4" fill="#0f172a" />
            {/* Warm Parka Jacket */}
            <path
              d="M14 34 C14 25, 44 25, 46 36 L48 76 L14 76 Z"
              fill="#0d9488"
            />
            {/* Scarf */}
            <path d="M18 32 Q30 38 42 32 L40 42 Q28 46 18 40 Z" fill="#f59e0b" />
            {/* Head & Winter Cap */}
            <circle cx="28" cy="19" r="11" fill="#fde68a" />
            <path d="M17 17 C18 5, 39 5, 40 17 Z" fill="#f59e0b" />
            <circle cx="29" cy="6" r="3.5" fill="#fef3c7" />
            {/* Reaching Caring Arm */}
            <path
              d="M22 39 Q4 48 -14 58"
              stroke="#0f766e"
              strokeWidth="8.5"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="-15" cy="58" r="4.5" fill="#fde68a" />
          </g>
        </g>

        {/* Floating Heart & Warmth Sparkles */}
        <g transform="translate(352, 174)">
          <g className="ws-heart-float">
            <path
              d="M0 6 C-4 -1, -12 1, -10 8 C-8 13, 0 18, 0 18 C0 18, 8 13, 10 8 C12 1, 4 -1, 0 6 Z"
              fill="#fb7185"
              opacity="0.9"
            />
          </g>
        </g>

        {/* Falling Foreground Snowflakes inside Scene */}
        <g fill="#f0f9ff">
          <circle cx="96" cy="40" r="2.2" className="ws-flake-a" />
          <circle cx="192" cy="18" r="1.8" className="ws-flake-b" />
          <circle cx="298" cy="24" r="2.4" className="ws-flake-c" />
          <circle cx="388" cy="14" r="1.9" className="ws-flake-a" />
          <circle cx="472" cy="36" r="2.1" className="ws-flake-b" />
          <circle cx="566" cy="22" r="2.3" className="ws-flake-c" />
          <circle cx="132" cy="96" r="1.7" className="ws-flake-c" />
          <circle cx="445" cy="88" r="2.0" className="ws-flake-a" />
        </g>
      </svg>
    </div>
  );
}
