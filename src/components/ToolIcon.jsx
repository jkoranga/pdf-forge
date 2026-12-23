import * as Icons from 'lucide-react';

export function ToolIcon({ name, size = 20, strokeWidth = 2, className = '', style }) {
  const Component = Icons[name] || Icons.FileText;
  return <Component size={size} strokeWidth={strokeWidth} className={className} style={style} />;
}
