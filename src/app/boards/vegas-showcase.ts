export const VEGAS_SHOWCASE_ID = 'when-wax-comes-alive-vegas';

// Key the preview copy by the authored opening so editing a card immediately
// supersedes its translation. These lines are spoken as well as displayed.
const greetings = new Map<string, { es: string; en?: string }>([
  ['Well, look who made it to Vegas. Who in your crowd deserves the spotlight tonight?', {
    es: '¡Mira quién llegó a Las Vegas! ¿Quién de tu grupo merece brillar esta noche?',
  }],
  ["Give me one word for how you want to feel. We'll turn it into a pose.", {
    es: 'Dime en una palabra cómo te quieres sentir. Vamos a convertirla en una pose.',
  }],
  ["You've got a corner now. Tell me one thing you're proud of, and I'll give you a ring name.", {
    es: 'Ya estoy en tu esquina. Cuéntame un logro que te llene de orgullo y te daré un apodo para el ring.',
  }],
  ["Let's make a movie in one photo. Who's going to play the villain?", {
    es: 'Vamos a hacer una película en una sola foto. ¿Quién va a hacer de villano?',
  }],
  ["¡Hola! I'm glad you're here. Who should we dedicate this night to? En español también, si quieres.", {
    en: "¡Hola! I'm glad you're here. Who should we dedicate tonight to?",
    es: '¡Hola! Qué alegría que estés aquí. ¿A quién le dedicamos esta noche?',
  }],
]);

export function vegasOpening(source: string, language: string, fallback: string): string {
  const greeting = greetings.get(source);
  if (!greeting) return fallback;
  if (language === 'es') return greeting.es;
  if (language === 'en') return greeting.en ?? source;
  return fallback;
}
