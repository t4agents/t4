import { FC } from 'react';
import { Outlet, useLocation } from 'react-router';
import Sidebar from './sidebar/Sidebar';
import Header from './header/Header';

const FullLayout: FC = () => {
    const { pathname } = useLocation();
    // 让首页和 notes 都用全宽流体布局
    const isFluid = pathname.startsWith('/app/apps/notes') || pathname === '/app';

    return (
        <div className="flex h-screen w-full overflow-hidden bg-white dark:bg-dark">
            {/* 左侧栏：固定高度 100% */}
            <div className="hidden xl:block xl:w-[270px] xl:shrink-0 h-full">
                <Sidebar />
            </div>

            {/* 主区域：上下 Flex，Header 固定，内容撑满剩余空间 */}
            <div className="flex flex-col min-w-0 flex-1 h-full">
                {pathname === '/app' ? (
                    <div className="xl:hidden">
                        <Header />
                    </div>
                ) : (
                    <Header />
                )}
                
                {/* 内容区：如果是流式页面，直接撑满剩余空间，不滚动整个页面，而是内部滚动 */}
                <div className={`flex-1 min-h-0 w-full ${isFluid ? 'overflow-hidden' : 'overflow-y-auto'}`}>
                    <div className={isFluid ? 'h-full' : 'container mx-auto px-6 py-6'}>
                        <main className="h-full">
                            <Outlet />
                        </main>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default FullLayout;