export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({
    ok: true,
    providers: {
      cerebras: Boolean(process.env.CEREBRAS_API_KEY),
      groq: Boolean(process.env.GROQ_API_KEY),
      openai: Boolean(process.env.OPENAI_API_KEY),
      gemini: Boolean(process.env.GEMINI_API_KEY),
    },
  });
}
