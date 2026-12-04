/** Normalizes user-sourced text and wraps it in an untrusted_text block for prompt templates. */
export const formatUserMessage = (text: string): string => {
    const formattedText = text.replace(/`/g, '').replace(/\s+/g, ' ').trim();

    if (formattedText.length === 0) {
        return '';
    }

    return '```untrusted_text\n' + formattedText + '\n```';
};
