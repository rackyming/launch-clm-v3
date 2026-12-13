import type { Metadata } from "next";
import { ToastHost } from "@/components/client";
import "./globals.css";

export const metadata: Metadata = {
  title: "元征合同全流程 AI 风险管控系统 V3.0",
  description: "合同发起、AI 审查、会签决策、清洁导出、用印归档与形式化监控",
};

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: "try{var t=localStorage.getItem('yz.theme');if(t==='dark'){document.documentElement.dataset.theme='dark';document.documentElement.classList.add('dark');}}catch(e){}",
          }}
        />
      </head>
      <body><ToastHost />{children}</body>
    </html>
  );
}
