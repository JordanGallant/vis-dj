'use client';

import Image from 'next/image';

export default function CDJ() {
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <Image
        src="/jogwheel.png"
        alt="CDJ Jogwheel"
        width={500}
        height={500}
        priority
      />
    </div>
  );
}