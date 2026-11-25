// Builds a directory tree from generated file paths for hierarchical
// display in the generate panel. Pure and order-deterministic: folders
// first, then alphabetical (locale-independent codepoint order), so the
// same generation always renders the same tree.

export interface FileTreeNode {
  name: string;
  /** Full slash path; for folders it is the directory path. */
  path: string;
  isDir: boolean;
  children: FileTreeNode[];
  /** Files in this subtree (1 for files). */
  fileCount: number;
}

export function buildFileTree(paths: string[]): FileTreeNode[] {
  const roots: FileTreeNode[] = [];
  for (const p of paths) {
    const segments = p.split('/').filter((s) => s.length > 0);
    if (segments.length === 0) continue;
    let siblings = roots;
    let prefix = '';
    segments.forEach((segment, i) => {
      prefix = prefix ? `${prefix}/${segment}` : segment;
      const isLast = i === segments.length - 1;
      let node = siblings.find((n) => n.name === segment && n.isDir === !isLast);
      if (!node) {
        node = { name: segment, path: prefix, isDir: !isLast, children: [], fileCount: 0 };
        siblings.push(node);
      }
      if (!isLast) {
        siblings = node.children;
      }
    });
  }
  const finalize = (nodes: FileTreeNode[]): FileTreeNode[] => {
    nodes.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });
    for (const n of nodes) {
      n.children = finalize(n.children);
      n.fileCount = n.isDir ? n.children.reduce((sum, c) => sum + c.fileCount, 0) : 1;
    }
    return nodes;
  };
  return finalize(roots);
}
