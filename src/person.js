/**
 * Visitors often talk to the chat as if it were Shimi: "Where have you
 * worked?". The embedding model cannot know who "you" is, so such questions
 * score too low and end as "not found". Naming the person before embedding
 * makes them match the passages about Shimi.
 */

/**
 * The first alternative is "Can you tell me ..." or "do you know ...", where
 * "you" is the chat, not Shimi. It is matched first so it is left as it is.
 */
const YOU =
  /\b(?:(?:can|could|would|will) you (?:please )?(?:tell|show|give|explain|help|find|list|describe)|do you know)\b|\b(yours?)\b|\b(?:(have|do|are|were) )?you(?:rself)?\b/gi;

/** "Why should I hire him?" On this site that is nearly always Shimi. */
const THIRD = /\b(?:he|him|his|himself|she|her|herself)\b/gi;

const THIRD_PERSON = { have: 'has', do: 'does', are: 'is', were: 'was' };

/**
 * @param {string} question
 * @returns {string} the question with "you", "your", "him" and the like replaced by the name
 */
export function namePerson(question) {
  return question.replace(THIRD, (match) => (match.toLowerCase() === 'his' ? "Shimi's" : 'Shimi')).replace(YOU, (match, possessive, verb) => {
    if (possessive) return "Shimi's";
    if (verb) return `${THIRD_PERSON[verb.toLowerCase()]} Shimi`;
    return match.includes(' ') ? match : 'Shimi';
  });
}
