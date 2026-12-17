export const FORMAT: string;
export const VERSION: number;
export const KINDS: string[];
export const LIMITS: {
  bodyBytes: number;
  text: number;
  contact: number;
  attachments: Record<string, number>;
};
export const ATTACHMENT_KEYS: string[];
export function lengthOf(text: string): number;
export function validString(value: unknown, max: number, min?: number): boolean;
