'use client';

interface LoaderProps {
  size?: 'sm' | 'md' | 'lg';
}

export default function Loader({ size = 'md' }: LoaderProps) {
  const dot = { sm: 6, md: 8, lg: 11 }[size];
  const gap = { sm: 5, md: 7, lg: 9 }[size];

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap }}>
      {[0, 1, 2].map(i => (
        <div
          key={i}
          style={{
            width: dot,
            height: dot,
            borderRadius: '50%',
            background: 'var(--accent)',
            animation: `glow-dot 1.5s ease-in-out ${i * 0.22}s infinite`,
          }}
        />
      ))}
    </div>
  );
}
