/**
 * Finds which projects a question names, by project name or alias, so the
 * retriever can prefer that project's passages. "Does Music Manager use
 * MCP?" should not be answered from another project's FAQ.
 */

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * @param {object[]} projects entries of PROJECTS in config.js
 * @returns {(question: string) => string[]} ids of the projects named, in config order
 */
export function createProjectMatcher(projects) {
  const patterns = projects.map((p) => {
    const names = [p.name, ...p.aliases].map((n) => escape(n.toLowerCase().replace(/[?!.]+$/, '')));
    // Whole words only, so "real" alone does not match "Is It Real?".
    return { id: p.id, re: new RegExp(`(^|[^\\p{L}\\p{N}])(${names.join('|')})(?=$|[^\\p{L}\\p{N}])`, 'u') };
  });
  return (question) => {
    const q = question.toLowerCase();
    return patterns.filter(({ re }) => re.test(q)).map(({ id }) => id);
  };
}
