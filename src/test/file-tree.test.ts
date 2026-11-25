import { describe, it, expect } from 'vitest';
import { buildFileTree } from '@/lib/file-tree';

describe('buildFileTree', () => {
  it('builds nested folders with subtree file counts', () => {
    const tree = buildFileTree([
      'src/Domain/Entities/Category.g.cs',
      'src/Domain/Entities/Product.g.cs',
      'src/Domain/Program.cs',
      'Dockerfile',
    ]);
    expect(tree.map((n) => n.name)).toEqual(['src', 'Dockerfile']); // dirs first
    const src = tree[0]!;
    expect(src.fileCount).toBe(3);
    const domain = src.children.find((n) => n.name === 'Domain')!;
    expect(domain.fileCount).toBe(3);
    const entities = domain.children.find((n) => n.name === 'Entities')!;
    expect(entities.children.map((n) => n.name)).toEqual(['Category.g.cs', 'Product.g.cs']);
    expect(domain.children.map((n) => n.name)).toEqual(['Entities', 'Program.cs']);
  });

  it('sorts folders before files, then alphabetically', () => {
    const tree = buildFileTree(['zebra.txt', 'beta/b.txt', 'alpha/a.txt', 'middle.txt']);
    expect(tree.map((n) => n.name)).toEqual(['alpha', 'beta', 'middle.txt', 'zebra.txt']);
  });

  it('records full slash paths on every node', () => {
    const tree = buildFileTree(['deploy/k8s/deployment.yaml']);
    const deploy = tree[0]!;
    const k8s = deploy.children[0]!;
    const file = k8s.children[0]!;
    expect(deploy.path).toBe('deploy');
    expect(k8s.path).toBe('deploy/k8s');
    expect(file).toMatchObject({ path: 'deploy/k8s/deployment.yaml', isDir: false, fileCount: 1 });
  });

  it('handles empty input and root-only files', () => {
    expect(buildFileTree([])).toEqual([]);
    const tree = buildFileTree(['a.txt', 'b.txt']);
    expect(tree.map((n) => n.fileCount)).toEqual([1, 1]);
  });
});
