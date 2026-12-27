'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CheckOutlined, CopyOutlined } from '@ant-design/icons';
import { message } from 'antd';

interface Props {
  code: string;
}

export default function CodeCopyButton({ code }: Props) {
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setStatus('success');
      message.success('代码已复制到剪贴板');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setStatus('idle'), 1500);
    } catch {
      setStatus('error');
      message.error('复制失败，请选中代码后手动复制');
    }
  };

  return (
    <>
      <button type="button" className="code-copy-btn" onClick={copy} aria-label={status === 'success' ? '代码已复制' : '复制代码'}>
        {status === 'success' ? <CheckOutlined aria-hidden="true" /> : <CopyOutlined aria-hidden="true" />}
        <span>{status === 'success' ? '已复制' : '复制'}</span>
      </button>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {status === 'success' ? '代码已复制到剪贴板' : status === 'error' ? '复制失败，请选中代码后手动复制' : ''}
      </span>
    </>
  );
}
