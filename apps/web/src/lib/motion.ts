import type { Transition } from "motion/react";

/** Template appear spring (Framer: stiffness 320, damping 55, mass 1). */
export const appearSpring: Transition = { type: "spring", stiffness: 320, damping: 55, mass: 1 };

/** Template hover tween for buttons (0.3s, ease 0.44,0,0.56,1). */
export const hoverTween: Transition = { type: "tween", duration: 0.3, ease: [0.44, 0, 0.56, 1] };
