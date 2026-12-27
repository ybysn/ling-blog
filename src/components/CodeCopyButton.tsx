'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CheckOutlined, CopyOutlined } from '@ant-design/icons';
import { message } from 'antd';

interface Props {
  code: string;
  id: string;
}

export default function CodeCopyButton({ code, id }: Props) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      message.success('代码已复制到剪贴板');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      message.error('复制失败，请选中代码后手动复制');
    }
  };

  return (
    <button type="button" className="code-copy-btn" onClick={copy} aria-label={copied ? '代码已复制' : '复制代码'} aria-live="polite">
      {copied ? <CheckOutlined aria-hidden="true" /> : <CopyOutlined aria-hidden="true" />}
      <span>{copied ? '已复制' : '复制'}</span>
    </button>
  );
}
