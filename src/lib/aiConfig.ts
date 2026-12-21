/** Whether the AI summary is switched on for this deployment: the key lives only in a server-side environment variable (decision 181). */
export const summaryEnabled = (): boolean => !!process.env.ANTHROPIC_API_KEY;
