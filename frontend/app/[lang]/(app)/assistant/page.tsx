import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AssistantChat } from "@/components/assistant/assistant-chat";
import { getDictionary } from "@/lib/i18n";
import { alternateLanguages, hasLocale } from "@/lib/i18n-config";

export async function generateMetadata({ params }: PageProps<"/[lang]/assistant">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: getDictionary(lang).assistant.metaTitle,
    alternates: { languages: alternateLanguages("/assistant") },
  };
}

// The AI assistant: questions about sales and products; sales, products and categories it
// prepares are saved only when the person confirms. The backend decides who may use it.
export default async function AssistantPage({ params }: PageProps<"/[lang]/assistant">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { assistant } = getDictionary(lang);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink">{assistant.heading}</h1>
        <p className="text-base text-muted-foreground">{assistant.subheading}</p>
      </div>
      <AssistantChat lang={lang} strings={assistant} />
    </div>
  );
}
