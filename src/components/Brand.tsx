import { brand } from '../data/seller'
import styles from './Brand.module.css'

export function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role="img"
      aria-label={brand.name}
      className={styles.mark}
    >
      <rect width="40" height="40" rx="11" fill="#155e46" />
      <path
        d="M20 8.5 30.5 14.4v11.8L20 32l-10.5-5.8V14.4L20 8.5Z"
        fill="none"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path
        d="M9.5 14.4 20 20.3l10.5-5.9M20 20.3V32"
        fill="none"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function Brand() {
  return (
    <div className={styles.brand}>
      <BrandMark />
      <span className={styles.text}>
        <span className={styles.name}>{brand.name}</span>
        <span className={styles.tagline}>{brand.tagline}</span>
      </span>
    </div>
  )
}
