import type { ReactNode } from 'react';

interface CoverArtworkProps {
  slug: string;
}

function Nodes({ points }: { points: [number, number][] }) {
  return <>{points.map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="4" />)}</>;
}

/** 每幅图取书的结构与材料，不依赖外部图片或字体。 */
export default function CoverArtwork({ slug }: CoverArtworkProps) {
  let art: ReactNode;
  switch (slug) {
    case 'dsa':
      art = <>
        <path d="m138 25-68 52m68-52 67 52M70 77l-38 56m38-56 43 56m92-56-40 56m40-56 39 56M32 133l47 48m34-48-43 48m95-48-44 48m84-48 42 48M79 181l38-24m48 24 40-24" />
        <Nodes points={[[138, 25], [70, 77], [205, 77], [32, 133], [113, 133], [165, 133], [244, 133], [79, 181], [117, 157], [165, 181], [205, 157]]} />
        <path className="cover-ink-fill" d="m113 122 11 11-11 11-11-11Z" />
      </>;
      break;
    case 'operating-systems':
      art = <>
        <circle cx="140" cy="106" r="72" /><circle cx="140" cy="106" r="47" /><circle cx="140" cy="106" r="20" />
        <path d="M140 20v22m0 128v22M54 106h22m128 0h22M79 45l16 16m90 90 16 16M79 167l16-16m90-90 16-16" />
        <path className="cover-accent-stroke" d="M140 59a47 47 0 0 1 42 67" />
        <circle className="cover-accent-fill" cx="182" cy="126" r="6" />
        <path d="M136 102h32v-9m-32 17h-19v12" />
      </>;
      break;
    case 'computer-networks':
      art = <>
        <path d="m44 54 80-30 88 34-62 45-58 38-48-45Zm80-30 26 79m62-45-64 83m-56-87 56 87m-56-43 108-38m-108 38 62-38" />
        <rect x="29" y="39" width="30" height="30" rx="4" /><rect x="199" y="43" width="30" height="30" rx="4" />
        <rect x="76" y="126" width="30" height="30" rx="4" /><rect x="137" y="128" width="30" height="30" rx="4" />
        <circle className="cover-accent-fill" cx="124" cy="24" r="6" /><circle className="cover-accent-fill" cx="150" cy="103" r="6" />
        <path d="M37 50h14m-7-7v14M207 54h14M83 141h15m47 2h15" />
      </>;
      break;
    case 'database-systems':
      art = <>
        <path d="M46 41h133v132H46zM46 75h133M46 109h133M92 41v132M137 41v132" />
        <path className="cover-accent-stroke" d="M54 83h30m16 0h29M54 117h30m16 26h29" />
        <path d="M198 45c23 0 35 7 35 15s-12 15-35 15-35-7-35-15 12-15 35-15Zm-35 15v35c0 8 12 15 35 15s35-7 35-15V60m-35 35v35c0 8 12 15 35 15s35-7 35-15V95" />
      </>;
      break;
    case 'computer-organization':
      art = <>
        <rect x="64" y="32" width="152" height="145" rx="8" /><rect x="94" y="62" width="92" height="85" rx="3" />
        <path d="M82 18v14m30-14v14m30-14v14m30-14v14m30-14v14M82 177v15m30-15v15m30-15v15m30-15v15m30-15v15M50 50H35m15 32H35m15 32H35m15 32H35m15 32H35m196-128h15m-15 32h15m-15 32h15m-15 32h15m-15 32h15M110 79h42v13h-26v14h38v24h-58" />
        <circle className="cover-accent-fill" cx="113" cy="128" r="5" />
      </>;
      break;
    case 'frontend-engineering':
      art = <>
        <rect x="25" y="35" width="230" height="142" rx="9" /><path d="M25 63h230M42 49h2m10 0h2m10 0h2" />
        <path className="cover-accent-stroke" d="m69 94-24 22 24 22m46-44 24 22-24 22M98 139l19-48" />
        <path d="M157 92h64m-64 19h45m-45 19h64m-64 19h31" />
      </>;
      break;
    case 'distributed-systems':
      art = <>
        <path d="m52 53 88-30 87 30-87 34Zm0 0v58l88 35 87-35V53M52 111l88 35 87-35m-87-53v88" />
        <path d="m65 143 75 28 76-28M65 155l75 28 76-28" />
        <rect className="cover-accent-fill" x="132" y="16" width="16" height="16" rx="2" />
        <path d="m70 64 70 27 69-27M70 121l70 27 69-27" />
      </>;
      break;
    case 'llm-engineering':
      art = <>
        <path d="M40 54h34V25h38v29h35V25h38v29h34v37h27v36h-27v36h-34v30h-38v-30h-35v30H74v-30H40v-36H19V91h21Z" />
        <path d="m74 54 38 38 35-38 38 37M40 91h72l35 36 38-36m-111 72 38-36 73 36" />
        <Nodes points={[[74, 54], [147, 54], [40, 91], [112, 92], [185, 91], [147, 127], [74, 163], [185, 163]]} />
        <circle className="cover-accent-fill" cx="147" cy="127" r="7" />
      </>;
      break;
    case 'cloud-native-infrastructure':
      art = <>
        <path d="M68 91a43 43 0 0 1 78-47 48 48 0 0 1 71 39 32 32 0 0 1 7 63H76a28 28 0 0 1-8-55Z" />
        <path d="M47 168h190M68 146v22m48-22v22m48-22v22m48-22v22M62 111h54V75h54v36h51M116 75v71m54-35v35M89 111v35m54-35v35" />
        <rect className="cover-accent-fill" x="110" y="69" width="12" height="12" /><rect className="cover-accent-fill" x="164" y="105" width="12" height="12" />
      </>;
      break;
    case 'web-application-security':
      art = <>
        <path d="m140 19 86 31v60c0 48-34 78-86 96-52-18-86-48-86-96V50Z" />
        <path d="M104 110V87a36 36 0 0 1 72 0v23" /><rect x="91" y="106" width="98" height="69" rx="10" />
        <circle className="cover-accent-fill" cx="140" cy="134" r="8" /><path d="M140 142v16M78 64l-18-9m142 9 18-9M65 103H37m176 0h30" />
      </>;
      break;
    case 'programming-languages-and-runtimes':
      art = <>
        <path d="m77 38-52 68 52 67m126-135 52 68-52 67M161 19l-47 173" />
        <path className="cover-accent-stroke" d="M45 187h54m81 0h55" />
        <circle cx="25" cy="106" r="5" /><circle cx="255" cy="106" r="5" />
      </>;
      break;
    case 'software-engineering-practice':
      art = <>
        <path d="M37 43h65v42H37zm140 0h65v42h-65zM37 136h65v42H37zm140 0h65v42h-65z" />
        <path d="M102 64h27v98h48M69 85v51m140-51v51" />
        <circle className="cover-accent-fill" cx="129" cy="64" r="6" /><circle className="cover-accent-fill" cx="129" cy="162" r="6" />
        <path d="m47 63 12 11 25-24m103 24 12 11 25-24M47 156l12 11 25-24m103 24 12 11 25-24" />
      </>;
      break;
    case 'compiler-construction':
      art = <>
        <path d="M31 43h57v125H31zm161 0h57v125h-57zM110 64h58m-58 21h58m-58 21h58m-58 21h58m-58 21h58" />
        <path className="cover-accent-stroke" d="m49 74 13 13-13 13m21-26v52m140-52-13 13 13 13m-21-26v52" />
        <path d="m153 154 12 12 24-27" />
      </>;
      break;
    case 'shijing':
      art = <>
        <path d="M36 21v157m17-163v163m17-163v163m17-163v163m17-163v163M31 39h79M31 153h79" />
        <path d="M126 139c32-17 52-46 77-81 16 23 28 39 44 48M126 139h120M129 155h117" />
        <path d="M170 56c14-16 32-20 55-15-15 5-24 14-30 27m-2-13c10-18 28-25 50-22" />
        <path className="cover-accent-stroke" d="M130 175c24-18 44-17 62 0 18-17 35-17 54 0" />
        <rect className="cover-seal" x="207" y="104" width="30" height="30" rx="2" /><path d="M214 112h16v14h-16zm8 0v14m-8-7h16" />
      </>;
      break;
    case 'chuci':
      art = <>
        {/* 香草：兰叶与茎 */}
        <path d="M63 178V92m0 34c-18-6-28-20-30-40 18 4 28 16 30 34m0 22c18-8 28-24 30-46-18 6-28 20-30 38m0-44c-12-10-16-26-12-44 14 8 18 24 14 40" />
        <path className="cover-accent-stroke" d="M63 178c0-18-4-30-14-40m14 40c2-20 10-34 24-44" />
        {/* 江水 */}
        <path d="M104 160c22-16 42-16 62 0 20-16 40-16 60 0M104 178c22-16 42-16 62 0 20-16 40-16 60 0" />
        {/* 凤鸟：昂首展翅 */}
        <path d="M150 92c10-26 30-40 56-42-8 10-10 20-8 30 14-4 28-2 42 6-18 2-30 10-38 22-8 12-22 16-38 12m-12-28c-8 6-12 16-12 30" />
        <circle className="cover-accent-fill" cx="196" cy="66" r="4" />
        <rect className="cover-seal" x="112" y="42" width="28" height="28" rx="2" /><path d="M119 50h14v14h-14zm7 0v14m-7-7h14" />
      </>;
      break;
    case 'gushi19':
      art = <>
        {/* 星辰与银河 */}
        <circle className="cover-accent-fill" cx="72" cy="46" r="4" /><circle className="cover-accent-fill" cx="120" cy="30" r="3" /><circle className="cover-accent-fill" cx="170" cy="44" r="4" /><circle className="cover-accent-fill" cx="214" cy="30" r="3" />
        <path d="M40 66c40-14 80-14 120 0s60 14 80 6" className="cover-accent-stroke" />
        {/* 织机：经线与梭 */}
        <path d="M52 96v88m18-88v88m18-88v88m18-88v88M46 96h66M46 184h66" />
        <path d="M46 128h66m-66 16h66" />
        <path className="cover-accent-stroke" d="M120 136h44m-22-8 22 8-22 8" />
        {/* 远行：道路与车马 */}
        <path d="M172 184c10-30 26-46 48-52m-48 52c14-22 32-34 54-36" />
        <circle cx="186" cy="162" r="9" /><circle cx="214" cy="162" r="9" /><path d="M186 162h28m-32-12 6-10h20l8 10" />
      </>;
      break;
    case 'caozhi':
      art = <>
        {/* 洛水与衣带：取《洛神赋》的水意，不复刻人物画像 */}
        <path d="M24 142c26-22 49-22 73 0 24 22 47 22 71 0 24-22 47-22 71 0M24 160c26-22 49-22 73 0 24 22 47 22 71 0 24-22 47-22 71 0M24 178c26-22 49-22 73 0 24 22 47 22 71 0 24-22 47-22 71 0" />
        <path className="cover-accent-stroke" d="M42 89c24-38 52-48 82-28 26 18 42 16 62-8 12-15 29-20 49-13-20 8-28 22-22 41 6 18 1 31-16 39-20 9-43 0-54-25-13-29-31-38-55-26-14 7-22 20-24 40" />
        {/* 白马与羁络：呼应集中的游侠诗与白马意象 */}
        <path d="M82 47c16-20 35-23 58-10l22-18 14 3 7 19 24 9-7 13-28-4-10 15-28-3-16 13-28-4-16 13-19-7 14-21Z" />
        <circle className="cover-accent-fill" cx="166" cy="31" r="3" />
        <path d="M113 57c20-5 39 1 57 15m-17-51 8 23-20 8" />
        <rect className="cover-seal" x="37" y="27" width="29" height="29" rx="2" /><path d="M44 35h15v14H44zm7 0v14m-7-7h15" />
      </>;
      break;
    case 'chinese-classical-literature':
      art = <>
        <path d="M26 166c37-14 55-52 85-75 23 26 42 41 64 54 21-30 38-56 62-77 13 42 24 67 36 98M26 166h247M32 181h235" />
        <path d="M58 23v118m23-130v130m23-118v118m23-130v130M53 38h57m-57 86h57" />
        <path d="M190 27c-16 10-28 8-43 3m43 3c11 11 23 14 39 9" />
        <rect className="cover-seal" x="205" y="115" width="32" height="32" rx="2" /><path d="M214 123h14v16h-14zm7 0v16m-7-8h14" />
      </>;
      break;
    case 'chinese-modern-literature':
      art = <>
        <path d="M28 27h224v151H28zM28 57h224M143 57v121M53 74h65m-65 14h65m-65 14h65m-65 14h65m-65 14h43m-43 14h65m-65 14h65m39-115h74m-74 14h74m-74 14h45m-45 14h74m-74 14h74m-74 14h51m-51 14h74" />
        <path className="cover-accent-stroke" d="M44 40h98m19 0h34" />
        <path d="M168 122v36m-11-26 11-10 11 10m-22 16 11 10 11-10" />
      </>;
      break;
    default:
      art = <><circle cx="140" cy="104" r="75" /><path d="M65 104h150M140 29v150" /></>;
  }
  return <g className="cover-artwork-lines">{art}</g>;
}
