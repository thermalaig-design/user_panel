import AppRoutes from "./routes/AppRoutes";
import { PermissionsProvider } from "./context/PermissionsContext";
import { ModuleFlagsProvider } from "./context/ModuleFlagsContext";
import FloatingChatbotButton from "./components/common/FloatingChatbotButton";
import PageTrackingListener from "./components/common/PageTrackingListener";
import SetuLogoutListener from "./components/common/SetuLogoutListener";

function App() {
  return (
    <PermissionsProvider>
      <ModuleFlagsProvider>
        <AppRoutes />
        <SetuLogoutListener />
        <FloatingChatbotButton />
        <PageTrackingListener />
      </ModuleFlagsProvider>
    </PermissionsProvider>
  );
}

export default App;
