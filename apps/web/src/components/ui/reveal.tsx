"use client";

import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";
import { appearSpring } from "@/lib/motion";

type RevealProps = HTMLMotionProps<"div"> & {
  /** Seconds before the spring starts (template uses 0, 0.1, 0.2, 0.3). */
  delay?: number;
  /** Start offset in px on the y axis (template default 40). */
  y?: number;
  /** Start scale (template uses 0.9 for product mocks, 0.8 for badges). */
  scale?: number;
};

/**
 * Appear-on-scroll wrapper matching the template's "onInView" appear effect:
 * opacity 0 → 1, y 40 → 0, spring 320/55, plays once.
 */
export function Reveal({ delay = 0, y = 40, scale = 1, children, ...rest }: RevealProps) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y, scale }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0 }}
      transition={{ ...appearSpring, delay }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}
