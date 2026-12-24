// Constante remplacée par esbuild à la construction (tools/build.mjs) : configuration publique de l'appli.
declare const __CONFIG__: {
  version: string; supabase: string; key: string; fn: string; site: string;
  levels: string[]; dict: string; common: string; course: string; duel: string;
  ads: null | { client: string; slot?: string };
};
// vrai seulement dans la version de test (crochets pour les tests automatiques)
declare const __TEST__: boolean;

// propriétés propres à certains navigateurs ou ajoutées par des scripts tiers (vérification de types seulement)
interface Window { adsbygoogle?: any[]; adBreak?: (o: any) => void; adConfig?: (o: any) => void; webkitAudioContext?: typeof AudioContext; LILOAPP?: any }
interface Navigator { standalone?: boolean; connection?: { effectiveType?: string; saveData?: boolean } }
interface EventTarget { closest?(sel: string): HTMLElement | null; id?: string; value?: string; tagName?: string }
