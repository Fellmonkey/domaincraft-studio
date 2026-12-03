import { useMemo, useState } from 'react';
import { ChevronRight, File, FileCode2, FileJson, FileText, Folder, FolderOpen } from 'lucide-react';
import { buildFileTree, type FileTreeNode } from '@/lib/file-tree';

function FileIcon({ name }: { name: string }) {
  if (name.endsWith('.cs') || name.endsWith('.csproj')) return <FileCode2 size={13} className="shrink-0 text-sky-500" />;
  if (name.endsWith('.json')) return <FileJson size={13} className="shrink-0 text-amber-500" />;
  if (name.endsWith('.md') || name.endsWith('.yaml') || name.endsWith('.yml')) {
    return <FileText size={13} className="shrink-0 text-muted-foreground" />;
  }
  return <File size={13} className="shrink-0 text-muted-foreground" />;
}

interface RowProps {
  node: FileTreeNode;
  depth: number;
  collapsed: ReadonlySet<string>;
  onToggle: (path: string) => void;
  selectedPath: string | null;
  onSelect: (path: string) => void;
}

function TreeRow({ node, depth, collapsed, onToggle, selectedPath, onSelect }: RowProps) {
  const expanded = !collapsed.has(node.path);

  if (node.isDir) {
    return (
      <div>
        <button
          type="button"
          role="treeitem"
          aria-expanded={expanded}
          aria-selected={false}
          onClick={() => onToggle(node.path)}
          className="flex w-full items-center gap-1 rounded py-0.5 pl-1 pr-2 text-left text-xs hover:bg-accent/50"
          title={node.path}
        >
          <ChevronRight
            size={12}
            className={`shrink-0 text-muted-foreground transition-transform duration-125 ease-out ${expanded ? 'rotate-90' : ''}`}
          />
          {expanded ? (
            <FolderOpen size={13} className="shrink-0 text-sky-500" />
          ) : (
            <Folder size={13} className="shrink-0 text-sky-500" />
          )}
          <span className="truncate font-medium">{node.name}</span>
          <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">{node.fileCount}</span>
        </button>
        {expanded && (
          <div className="ml-[13px] border-l border-themed/60 pl-1 motion-fade-in">
            {node.children.map((child) => (
              <TreeRow
                key={child.path}
                node={child}
                depth={depth + 1}
                collapsed={collapsed}
                onToggle={onToggle}
                selectedPath={selectedPath}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  const selected = node.path === selectedPath;
  return (
    <button
      type="button"
      role="treeitem"
      aria-selected={selected}
      onClick={() => onSelect(node.path)}
      style={{
        animationDelay: `${Math.min(depth * 30, 160)}ms`,
        animationFillMode: 'backwards',
      }}
      className={`motion-fade-in flex w-full items-center gap-1.5 rounded py-0.5 pl-1 pr-2 text-left text-xs ${
        selected ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50'
      }`}
      title={node.path}
    >
      <span className="w-3 shrink-0" aria-hidden="true" />
      <FileIcon name={node.name} />
      <span className="truncate font-mono">{node.name}</span>
    </button>
  );
}

export default function FileTree({
  paths,
  selectedPath,
  onSelect,
}: {
  paths: string[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
}) {
  const tree = useMemo(() => buildFileTree(paths), [paths]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  // Collapsed state resets by remount: the parent keys this component by
  // generation, so a new generation starts fully expanded.
  const toggle = (path: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <div role="tree" aria-label="Generated files" className="py-1">
      {tree.map((node) => (
        <TreeRow
          key={node.path}
          node={node}
          depth={0}
          collapsed={collapsed}
          onToggle={toggle}
          selectedPath={selectedPath}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
