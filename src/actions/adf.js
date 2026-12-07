/**
 * Jira returns descriptions and comments in Atlassian Document Format (ADF),
 * a JSON tree. The agent only needs readable text, so we flatten the tree.
 */
export const adfToText = (node) => {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';

  const children = (node.content || []).map(adfToText).join('');

  // Block-level nodes end with a newline so paragraphs stay separate.
  const blockTypes = ['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote'];
  return blockTypes.includes(node.type) ? `${children}\n` : children;
};
