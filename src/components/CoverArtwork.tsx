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
    case 'wenxin':
      art = <>
        {/* 文心：心象与经纬；雕龙：环绕的龙形，不复制历史插图 */}
        <path d="M138 169C113 146 71 118 63 86c-7-28 13-49 37-47 18 1 32 13 40 28 8-15 22-27 40-28 24-2 44 19 37 47-8 32-50 60-77 83Z" />
        <path d="M94 83h92M83 105h114M104 127h72M140 39v130" />
        <path className="cover-accent-stroke" d="M45 160c-22-28-24-65-5-92 17-24 47-35 76-29m79 0c30-5 60 6 77 30 18 26 16 62-5 90M38 68c19 1 30 8 38 21m127-21c-19 1-30 8-38 21" />
        <path d="M37 68c-3-15 3-28 18-35 2 13 9 20 22 23m166 12c3-15-3-28-18-35-2 13-9 20-22 23" />
        <circle className="cover-accent-fill" cx="140" cy="83" r="5" />
        <rect className="cover-seal" x="214" y="145" width="30" height="30" rx="2" /><path d="M221 153h16v14h-16zm8 0v14m-8-7h16" />
      </>;
      break;
    case 'nahan':
      art = <>
        {/* 铁屋与窗：呐喊自序的核心意象 */}
        <path d="M47 42h186v132H47zM65 60h150v96H65z" />
        <path className="cover-accent-stroke" d="M140 60v96M65 108h150" />
        <path d="M35 29h210v159H35zM35 174l-15 14m225-14 15 14M35 29 20 15m225 14 15-14" />
        <path d="M87 139c14-16 25-20 37-10m32 0c12-10 23-6 37 10M105 85c8-9 17-9 25 0m20 0c8-9 17-9 25 0" />
        <circle className="cover-accent-fill" cx="140" cy="108" r="6" />
      </>;
      break;
    case 'panghuang':
      art = <>
        {/* 岔路、灯与雪：彷徨中的行路、长明灯与祝福 */}
        <path d="M136 187V132c0-24-35-26-35-50V44m35 88c0-24 38-26 38-50V44" />
        <path className="cover-accent-stroke" d="M136 187c16-29 48-42 78-52M136 187c-17-29-47-42-78-52" />
        <path d="M87 44h28v35H87zm73 0h28v35h-28zM78 44h46m27 0h46M101 79v13m73-13v13" />
        <path d="M76 52v19m98-19v19" />
        <circle className="cover-accent-fill" cx="101" cy="62" r="5" /><circle className="cover-accent-fill" cx="174" cy="62" r="5" />
        <path d="m42 30 5 8m22-15-2 10m122-3 5-8m32 22 8-5M40 104l8 4m174-3 8 4" />
      </>;
      break;
    case 'taoyuanming':
      art = <>
        {/* 东篱、菊花与南山：田园诗的空间关系，而非人物肖像 */}
        <path d="M28 167c31-29 56-37 89-16 34 21 59 19 88-9 25-24 44-29 63-18M28 181h239" />
        <path d="M38 142V67m26 75V91m26 51V63m26 79V92m26 50V65m26 77V89m26 53V66m26 76V92M31 88h169M31 116h169" />
        <path className="cover-accent-stroke" d="M213 135V62m-25 25c17-3 25-11 25-25 0 14 8 22 25 25-17 3-25 11-25 25 0-14-8-22-25-25Zm-12 47c12-2 21-9 25-21 4 12 13 19 25 21-12 2-21 9-25 21-4-12-13-19-25-21Z" />
        <circle className="cover-accent-fill" cx="213" cy="62" r="5" />
        <rect className="cover-seal" x="43" y="27" width="28" height="28" rx="2" /><path d="M50 35h14v13H50zm7 0v13m-7-7h14" />
      </>;
      break;
    case 'zhaohuaxishi':
      art = <>
        {/* 朝花与夕照：花枝、窗格和百草园的叶片 */}
        <circle className="cover-accent-stroke" cx="205" cy="57" r="27" />
        <path d="M29 174h224M54 174V93m32 81v-61m31 61V79m34 95v-78m35 78v-56m32 56V91" />
        <path d="M41 112c17-2 28-11 32-28 5 17 16 26 33 28-17 2-28 11-33 28-4-17-15-26-32-28Zm78-15c15-2 25-10 29-25 4 15 14 23 29 25-15 2-25 10-29 25-4-15-14-23-29-25Z" />
        <path className="cover-accent-stroke" d="M174 137c13-22 29-29 48-19-7 21-23 28-48 19Zm0 0c-15-18-31-21-47-9 10 19 26 22 47 9Z" />
        <path d="M29 38h96v31H29zM42 49h70M42 58h46" />
        <rect className="cover-seal" x="205" y="151" width="28" height="28" rx="2" /><path d="M212 158h14v14h-14zm7 0v14m-7-7h14" />
      </>;
      break;
    case 'yecao':
      art = <>
        {/* 野草、影子与微火：从暗夜地表生长出的细线 */}
        <path d="M25 178h231M42 178c3-40 0-70-9-94m9 94c8-31 20-55 36-73m18 73c-4-46-1-81 10-106m-10 106c8-36 20-62 37-78m20 78c-2-52 4-93 19-122m-19 122c11-45 28-77 50-95m15 95c-4-34-1-63 10-87m-10 87c9-27 21-46 37-57" />
        <path className="cover-accent-stroke" d="M157 137c-22-19-20-38-5-57 1 16 8 24 20 29 14-17 18-35 12-55 30 30 28 57-6 83-8 6-14 6-21 0Z" />
        <path d="M64 48c14 15 20 33 18 55M99 39c11 18 15 38 12 59M212 77c11 13 16 29 15 47" />
        <circle className="cover-accent-fill" cx="169" cy="115" r="5" />
        <rect className="cover-seal" x="39" y="26" width="29" height="29" rx="2" /><path d="M46 34h15v14H46zm7 0v14m-7-7h15" />
      </>;
      break;
    case 'lunyu':
      art = <>
        {/* 竹简、问答与礼序：语录体的册页结构 */}
        <path d="M36 24v162m23-162v162m23-162v162m23-162v162M29 44h83M29 166h83" />
        <path d="M139 54h102v92H139zM157 73h66m-66 18h66m-66 18h42" />
        <path className="cover-accent-stroke" d="M139 158c25-19 49-19 72 0m-72 17c25-19 49-19 72 0" />
        <circle className="cover-accent-fill" cx="224" cy="127" r="5" />
        <rect className="cover-seal" x="205" y="27" width="29" height="29" rx="2" /><path d="M212 34h15v15h-15zm7 0v15m-7-8h15" />
      </>;
      break;
    case 'mengzi':
      art = <>
        {/* 阶梯式对话与浩然之气：层进的论辩而非静止格言 */}
        <path d="M34 168h44v-35h43v-35h43V63h43V28h44M34 185h217" />
        <path className="cover-accent-stroke" d="M54 51c30 7 48 28 55 60m-5-72c33 16 54 43 62 82m-3-81c34 20 56 50 66 89" />
        <circle cx="54" cy="51" r="7" /><circle cx="104" cy="39" r="7" /><circle cx="163" cy="40" r="7" />
        <path d="M40 74h35m19-7h36m23 1h37" />
        <rect className="cover-seal" x="41" y="115" width="29" height="29" rx="2" /><path d="M48 122h15v15H48zm7 0v15m-7-8h15" />
      </>;
      break;
    case 'zhuangzi':
      art = <>
        {/* 鲲鹏、蝴蝶与无何有之乡：以变形和留白作图 */}
        <path d="M25 158c29-26 58-27 88-4 29 23 58 22 86-4 23-21 43-23 60-12M25 177c29-26 58-27 88-4 29 23 58 22 86-4 23-21 43-23 60-12" />
        <path className="cover-accent-stroke" d="M32 114c32-10 55-31 70-62 20 28 43 38 72 31 29-7 55-1 77 20-32-6-55 2-72 24-22-13-43-13-65 0-19-16-46-21-82-13Z" />
        <path d="M119 51c-18-25-43-25-49-3-5 19 12 35 49 42Zm0 0c18-25 43-25 49-3 5 19-12 35-49 42Zm0 0v61m-8-45-14-12m30 12 14-12" />
        <circle className="cover-accent-fill" cx="119" cy="52" r="4" />
        <rect className="cover-seal" x="213" y="25" width="28" height="28" rx="2" /><path d="M220 32h14v14h-14zm7 0v14m-7-7h14" />
      </>;
      break;
    case 'shanhaijing':
      art = <>
        {/* 山系、海潮与异兽角：取十八经的空间秩序，不描摹古图 */}
        <path d="m24 154 49-78 35 46 43-91 47 93 30-46 42 76M24 169h246M31 184h232" />
        <path className="cover-accent-stroke" d="M26 141c24-15 46-15 68 0 22 15 44 15 66 0 22-15 44-15 66 0 18 12 32 13 46 5" />
        <path d="M161 77c-9-21-5-41 11-59m-11 59c16-18 33-23 55-16m-55 16c13 8 25 9 37 3m-37-3-18-15" />
        <circle className="cover-accent-fill" cx="192" cy="70" r="4" />
        <rect className="cover-seal" x="42" y="28" width="29" height="29" rx="2" /><path d="M49 35h15v15H49zm7 0v15m-7-8h15" />
      </>;
      break;
    case 'shishuo':
      art = <>
        {/* 门类册页与清谈扇：短则分行，人物关系以对话留白呈现 */}
        <path d="M37 29h116v150H37zM54 51h82m-82 20h82m-82 20h57m-57 20h82m-82 20h67" />
        <path className="cover-accent-stroke" d="M179 166c-17-41-7-86 30-118 32 35 42 76 25 118-18 11-37 11-55 0Zm30-118 25 118m-25-118-55 118m55-118v128" />
        <path d="M175 177h63" />
        <circle className="cover-accent-fill" cx="209" cy="48" r="5" />
      </>;
      break;
    case 'soushenji':
      art = <>
        {/* 志怪卷册、狐火与夜路：由人间路径伸向幽微处 */}
        <path d="M38 174V55c0-17 13-30 30-30s30 13 30 30v119M38 55h60M38 174h60" />
        <path d="M54 73h28m-28 20h28m-28 20h28m-28 20h28" />
        <path className="cover-accent-stroke" d="M146 181c-8-39 13-56 36-75 20-17 25-37 18-66 36 27 45 60 23 87-9 11-12 27-4 48-26 13-51 15-73 6Z" />
        <path d="M169 155c-5-20 4-33 21-45 11 19 11 33-1 47-7 5-14 4-20-2Z" />
        <circle className="cover-accent-fill" cx="221" cy="68" r="4" />
        <path d="M117 187h127" />
      </>;
      break;
    case 'tangshi300':
      art = <>
        {/* 七言诗行、明月与关山：选本的节律与远行意象 */}
        <path d="M37 29h113v151H37zM55 51h77m-77 20h77m-77 20h77m-77 20h54m-54 20h77m-77 20h64" />
        <circle className="cover-accent-stroke" cx="207" cy="66" r="28" />
        <path d="M168 166c21-28 43-40 74-36m-74 36c20-17 43-20 70-9m-71 23h86" />
        <path className="cover-accent-stroke" d="M185 147V99m-13 18c9-2 14-8 15-18 2 10 7 16 16 18-9 2-14 8-16 18-2-10-7-16-15-18Z" />
        <rect className="cover-seal" x="211" y="137" width="29" height="29" rx="2" /><path d="M218 144h15v15h-15zm7 0v15m-7-8h15" />
      </>;
      break;
    case 'songci300':
      art = <>
        {/* 长短句、水调与花影：用错落行距表现词的句法 */}
        <path d="M36 29h108v150H36zM54 51h72m-72 18h43m-43 20h77m-77 18h57m-57 20h35m-35 20h69m-69 20h49" />
        <path className="cover-accent-stroke" d="M166 154c24-18 47-18 69 0m-69 17c24-18 47-18 69 0" />
        <path d="M204 138V51m-25 26c16-2 24-11 25-27 3 16 12 24 28 27-16 2-25 11-28 27-2-16-11-24-25-27Z" />
        <circle className="cover-accent-fill" cx="204" cy="51" r="4" />
        <path d="M161 101c17-7 28-18 34-33m-34 33c16 0 28 6 37 19" />
        <rect className="cover-seal" x="44" y="143" width="28" height="28" rx="2" /><path d="M51 150h14v14H51zm7 0v14m-7-7h14" />
      </>;
      break;
    case 'qianjiashi':
      art = <>
        {/* 启蒙课本、四时景物与四卷诗格 */}
        <path d="M35 28h113v151H35zM52 48h78m-78 18h78m-78 18h55m-55 18h78m-78 18h43m-43 18h78m-78 18h64" />
        <path className="cover-accent-stroke" d="M170 167c24-22 48-22 72 0m-72 17h72M204 145V70" />
        <path d="M204 91c-22-2-34-14-37-35 21 2 34 13 37 35Zm0 23c22-2 34-14 37-35-21 2-34 13-37 35Z" />
        <circle className="cover-accent-stroke" cx="204" cy="48" r="19" />
        <rect className="cover-seal" x="174" y="137" width="27" height="27" rx="2" /><path d="M181 144h13v13h-13zm6 0v13m-6-7h13" />
      </>;
      break;
    case 'taiping-yuefu':
      art = <>
        {/* 九卷册页、曲牌节拍与元代乐声 */}
        <path d="M34 29h110v150H34zM51 48h77m-77 20h77m-77 20h53m-53 20h77m-77 20h64m-64 20h77m-77 20h51" />
        <path className="cover-accent-stroke" d="M169 171V57c0-17 14-29 30-29h38v127c0 17-14 29-30 29-21 0-38-5-38-13Z" />
        <path d="M184 62v87m0-68c14-14 27-14 38-3m-38 24c14-14 27-14 38-3m-38 24c14-14 27-14 38-3" />
        <circle className="cover-accent-fill" cx="184" cy="154" r="10" />
        <path d="M159 40h24m-24 12h24M159 179h24" />
        <rect className="cover-seal" x="203" y="28" width="28" height="28" rx="2" /><path d="M210 35h14v14h-14zm7 0v14m-7-7h14" />
      </>;
      break;
    case 'shangshijie':
      art = <>
        {/* 商市街：窗、楼梯与城市雪夜 */}
        <path d="M42 174h196M62 174V64h151v110M78 64V42h119v22M94 174v-35h32v35m35 0v-35h32v35" />
        <path d="M77 83h35v29H77zm58 0h35v29h-35zM77 126h35v22H77zm58 0h35v22h-35z" />
        <path className="cover-accent-stroke" d="M45 183h42l-9-12h36l-9-12h36l-9-12h36l-9-12h36" />
        <path d="m49 31 4 8m32-14-2 10m126-3 5 9m30 2-8 5" />
        <circle className="cover-accent-fill" cx="95" cy="97" r="4" />
      </>;
      break;
    case 'yudafu-fiction':
      art = <>
        {/* 沉沦：海平线、孤舟与三篇小说的书页 */}
        <path d="M28 154c25-17 48-17 71 0 23 17 46 17 69 0 23-17 46-17 71 0M28 174c25-17 48-17 71 0 23 17 46 17 69 0 23-17 46-17 71 0" />
        <path className="cover-accent-stroke" d="m85 129 58 28 58-28-58 13Zm58 0V50l40 63" />
        <path d="M55 35h66v72H55zM67 50h42m-42 15h42m-42 15h29M173 32h51v72h-51zM183 48h31m-31 15h31m-31 15h22" />
        <circle className="cover-accent-stroke" cx="143" cy="42" r="16" />
      </>;
      break;
    case 'yunyou':
      art = <>
        {/* 云游：流云、车轨与放开的诗行 */}
        <path d="M28 154c36-26 65-22 99 4 32 25 64 22 106-10M28 179h222M45 194h190" />
        <path className="cover-accent-stroke" d="M39 82c5-19 21-30 39-23 10-28 48-32 66-7 28-9 54 7 57 31 20 0 33 11 35 28H44c-10-8-12-18-5-29Z" />
        <path d="M80 120c-4 20-2 37 6 53m111-57c9 15 13 29 10 43M53 137h155M70 150h112" />
        <path d="M37 32h81v47H37zM49 47h55m-55 16h37" />
        <circle className="cover-accent-fill" cx="197" cy="173" r="5" />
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
