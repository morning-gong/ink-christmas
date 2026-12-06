interface InkFallbackProps {
  reason: string
  onRetry: () => void
}

/**
 * WebGL 不可用时的静态水墨画卷。
 * 仍是同一套视觉语言：宣纸、远山、墨树、金点、朱印。
 */
export default function InkFallback({ reason, onRetry }: InkFallbackProps) {
  return (
    <div className="scene-fallback" role="img" aria-label="静态水墨圣诞树画卷">
      <svg className="fallback-art" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <defs>
          <linearGradient id="fallback-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fbf7ed" />
            <stop offset="0.62" stopColor="#f2ecdf" />
            <stop offset="1" stopColor="#e7deca" />
          </linearGradient>
          <radialGradient id="fallback-halo" cx="0.5" cy="0.42" r="0.55">
            <stop offset="0" stopColor="#fffaf0" stopOpacity="0.85" />
            <stop offset="1" stopColor="#fffaf0" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="fallback-tree" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3a352d" />
            <stop offset="0.45" stopColor="#211e1a" />
            <stop offset="1" stopColor="#15130f" />
          </linearGradient>
          <filter id="fallback-rough" x="-20%" y="-20%" width="140%" height="140%">
            <feTurbulence type="fractalNoise" baseFrequency="0.021 0.045" numOctaves="4" seed="17" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="11" xChannelSelector="R" yChannelSelector="G" />
          </filter>
          <filter id="fallback-wash" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="16" />
          </filter>
        </defs>

        <rect width="1200" height="800" fill="url(#fallback-sky)" />
        <ellipse cx="600" cy="360" rx="420" ry="330" fill="url(#fallback-halo)" />

        <g opacity="0.55" filter="url(#fallback-rough)">
          <path
            d="M-40 635 C90 565 160 590 238 520 C308 456 350 470 408 498 C482 410 548 430 606 470 C690 380 768 398 834 470 C918 420 1010 452 1082 502 C1138 540 1192 530 1250 500 L1250 840 L-40 840 Z"
            fill="#8e887c"
            opacity="0.18"
          />
          <path
            d="M-20 690 C96 632 168 666 252 608 C328 556 400 574 470 612 C550 546 618 560 690 610 C776 552 864 568 936 618 C1024 586 1120 610 1220 662 L1220 840 L-20 840 Z"
            fill="#5f594e"
            opacity="0.16"
          />
          <path
            d="M120 720 C196 678 252 688 322 650 C392 612 438 630 498 666 C552 704 604 684 650 652 C720 610 774 630 828 670 C892 716 960 706 1088 740 L1088 840 L120 840 Z"
            fill="#36322a"
            opacity="0.13"
          />
        </g>

        <g opacity="0.5" filter="url(#fallback-wash)">
          <ellipse cx="598" cy="676" rx="235" ry="32" fill="#29251f" opacity="0.22" />
          <ellipse cx="590" cy="690" rx="330" ry="42" fill="#4e4639" opacity="0.10" />
        </g>

        <g filter="url(#fallback-rough)">
          <path d="M588 650 L588 478 L612 478 L612 650 Z" fill="#17140f" opacity="0.82" />
          <path
            d="M600 130 C626 188 640 238 662 280 L716 334 L682 338 L780 430 L744 436 L842 538 L796 544 L884 628 L318 628 L398 544 L352 538 L450 436 L414 430 L512 338 L478 334 L538 280 C560 238 574 188 600 130 Z"
            fill="url(#fallback-tree)"
            opacity="0.93"
          />
          <path
            d="M600 198 C576 274 548 334 502 398 C438 484 376 540 320 584"
            fill="none"
            stroke="#0d0b09"
            strokeWidth="5"
            strokeLinecap="round"
            opacity="0.56"
          />
          <path
            d="M604 236 C628 310 660 366 712 428 C768 494 818 540 866 576"
            fill="none"
            stroke="#0d0b09"
            strokeWidth="4.5"
            strokeLinecap="round"
            opacity="0.5"
          />
          <path
            d="M600 324 C570 378 528 420 470 456 M604 388 C644 438 692 472 750 502 M600 506 C558 550 512 578 458 598 M604 562 C650 592 706 612 764 626"
            fill="none"
            stroke="#0c0a08"
            strokeWidth="3"
            strokeLinecap="round"
            opacity="0.42"
          />
        </g>

        <g fill="#171411" opacity="0.44">
          {Array.from({ length: 58 }, (_, index) => {
            const t = index / 58
            const y = 188 + t * 422
            const spread = 156 * (1 - t)
            const x = 600 + Math.sin(index * 2.47) * spread
            const radius = 1.1 + (index % 4) * 0.55
            return <circle key={index} cx={x} cy={y} r={radius} />
          })}
        </g>

        <g fill="#a9853c">
          <path
            d="M600 112 L606 130 L625 130 L610 141 L616 159 L600 148 L584 159 L590 141 L575 130 L594 130 Z"
            opacity="0.9"
          />
          <circle cx="666" cy="286" r="2.4" />
          <circle cx="526" cy="344" r="1.8" />
          <circle cx="702" cy="418" r="2.1" />
          <circle cx="478" cy="476" r="1.7" />
          <circle cx="754" cy="558" r="2.6" />
          <circle cx="438" cy="606" r="1.6" />
        </g>

        <g fill="#6f685d" opacity="0.28">
          {Array.from({ length: 70 }, (_, index) => {
            const x = ((index * 137) % 1160) + 20
            const y = ((index * 83) % 720) + 30
            return <circle key={index} cx={x} cy={y} r={index % 5 === 0 ? 1.6 : 0.9} />
          })}
        </g>
      </svg>

      <div className="fallback-note" role="status">
        <span className="fallback-kicker">静态水墨 · FALLBACK</span>
        <h2>此境暂未启用三维渲染</h2>
        <p>{reason}</p>
        <p className="fallback-tip">
          可以继续浏览这幅静态水墨；开启浏览器硬件加速，或换用支持 WebGL2 的 Chrome / Edge 后重新研墨。
        </p>
        <button type="button" className="chip primary fallback-retry" onClick={onRetry}>
          重新研墨
        </button>
      </div>
    </div>
  )
}
