/**
 * HomeHeroOrbit — a órbita de avatares da home das Personas Sintéticas.
 *
 * Era o hero da home até 13/07, quando o time de especialistas do Squad assumiu
 * o lugar. Volta aqui como a home do cliente SEM a tool AI Squads (regra 7 de
 * `feature-flags-tools.md`, na raiz do monorepo): sem squad, a plataforma é
 * Personas + Quali, e a home fala disso. Decorativo (`aria-hidden`): as
 * ilustrações são avatares gerados por seed, não pessoas reais.
 */

import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { generateAvatar } from "@/lib/avatar";
import "./HomeHeroOrbit.css";

interface HomeHeroOrbitProps {
  className?: string;
}

type AvatarSeed = {
  seed: string;
  sexo: "Feminino" | "Masculino";
  idade: number;
};

const OUTER_AVATARS: AvatarSeed[] = [
  { seed: "ana-lima", sexo: "Feminino", idade: 28 },
  { seed: "bruno-souza", sexo: "Masculino", idade: 34 },
  { seed: "clara-neto", sexo: "Feminino", idade: 45 },
  { seed: "diego-alves", sexo: "Masculino", idade: 52 },
  { seed: "eva-rocha", sexo: "Feminino", idade: 24 },
];
const MID_AVATARS: AvatarSeed[] = [
  { seed: "felipe-rios", sexo: "Masculino", idade: 38 },
  { seed: "gabi-prado", sexo: "Feminino", idade: 31 },
  { seed: "henrique-sa", sexo: "Masculino", idade: 47 },
];
const INNER_AVATARS: AvatarSeed[] = [
  { seed: "isa-martins", sexo: "Feminino", idade: 36 },
  { seed: "joao-pinho", sexo: "Masculino", idade: 29 },
];

function useAvatarUri(seeds: AvatarSeed[]) {
  return useMemo(
    () => seeds.map((s) => ({ ...s, uri: generateAvatar(s) })),
    [seeds],
  );
}

function OrbitRing({ size, className }: { size: number; className?: string }) {
  const cx = size / 2;
  const r = cx - 2.5;
  const gradientId = `orbit-ring-grad-${size}`;
  return (
    <svg
      className={cn("orbit-ring", className)}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      fill="none"
    >
      <circle
        cx={cx}
        cy={cx}
        r={r}
        stroke={`url(#${gradientId})`}
        strokeDasharray="4 6"
        strokeLinecap="round"
      />
      <defs>
        <linearGradient
          id={gradientId}
          x1="0"
          y1="0"
          x2={size}
          y2={size}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0.146" stopColor="currentColor" stopOpacity="0" />
          <stop offset="0.302" stopColor="currentColor" stopOpacity="0.4" />
          <stop offset="0.427" stopColor="currentColor" stopOpacity="1" />
          <stop offset="0.568" stopColor="currentColor" stopOpacity="0" />
          <stop offset="0.682" stopColor="currentColor" stopOpacity="0.66" />
          <stop offset="0.807" stopColor="currentColor" stopOpacity="0.29" />
          <stop offset="0.899" stopColor="currentColor" stopOpacity="0.37" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function OrbitTrack({
  avatars,
  ring,
}: {
  avatars: (AvatarSeed & { uri: string })[];
  ring: "outer" | "mid" | "inner";
}) {
  return (
    <div className={`orbit-track orbit-track--${ring}`}>
      {avatars.map((a, i) => (
        <div
          key={a.seed}
          className={`orbit-slot orbit-slot--${ring}`}
          style={{ "--angle": `${(360 / avatars.length) * i}deg` } as React.CSSProperties}
        >
          <div className={`orbit-avatar orbit-avatar--${ring}`}>
            <img src={a.uri} alt="" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function HomeHeroOrbit({ className }: HomeHeroOrbitProps) {
  const outer = useAvatarUri(OUTER_AVATARS);
  const mid = useAvatarUri(MID_AVATARS);
  const inner = useAvatarUri(INNER_AVATARS);

  // Os anéis pegam a cor do texto (`currentColor`): o fúcsia do asterisco do
  // logo, pelo token `--brand-spark`, como na órbita original.
  return (
    <div
      className={cn("orbit-root text-brand-spark", className)}
      aria-hidden="true"
      data-testid="home-hero-orbit"
    >
      <div className="orbit-blur" />

      <OrbitRing size={680} />
      <OrbitRing size={600} />
      <OrbitRing size={520} />

      <OrbitTrack avatars={outer} ring="outer" />
      <OrbitTrack avatars={mid} ring="mid" />
      <OrbitTrack avatars={inner} ring="inner" />
    </div>
  );
}
