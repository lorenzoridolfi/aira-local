import { CircleCheck, createLucideIcon } from "lucide-react";

/** O círculo tracejado do `CircleDashed` com o traço do `CircleCheck`: o lucide desta
    versão (0.487) não tem o par, e subir a versão mexe no lockfile. Mesma grade 24×24 e
    mesmo traço dos dois de onde saiu. */
const CircleDashedCheck = createLucideIcon("circle-dashed-check", [
  ["path", { d: "M10.1 2.182a10 10 0 0 1 3.8 0", key: "5ilxe3" }],
  ["path", { d: "M13.9 21.818a10 10 0 0 1-3.8 0", key: "11zvb9" }],
  ["path", { d: "M17.609 3.721a10 10 0 0 1 2.69 2.7", key: "1iw5b2" }],
  ["path", { d: "M2.182 13.9a10 10 0 0 1 0-3.8", key: "c0bmvh" }],
  ["path", { d: "M20.279 17.609a10 10 0 0 1-2.7 2.69", key: "1ruxm7" }],
  ["path", { d: "M21.818 10.1a10 10 0 0 1 0 3.8", key: "qkgqxc" }],
  ["path", { d: "M3.721 6.391a10 10 0 0 1 2.7-2.69", key: "1mcia2" }],
  ["path", { d: "M6.391 20.279a10 10 0 0 1-2.69-2.7", key: "1fvljs" }],
  ["path", { d: "m9 12 2 2 4-4", key: "dzmm74" }],
]);

/**
 * O ícone do que se diz ao agente: as regras do cliente para ele (aba do cliente) e a
 * tarefa e a condução da fase ("Quem participa" do Workflows). O círculo diz o estado:
 * tracejado enquanto não há texto, cheio quando há. Até 20/10 era o lápis, que lia como
 * editar, e por algumas horas a placa de direção (`Signpost`), que não dizia o estado.
 */
export function IconeDeInstrucao({ definida, className }: { definida: boolean; className?: string }) {
  return definida ? <CircleCheck className={className} /> : <CircleDashedCheck className={className} />;
}
