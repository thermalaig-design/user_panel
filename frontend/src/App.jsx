import AppRoutes from "./routes/AppRoutes";
import { PermissionsProvider } from "./context/PermissionsContext";
import { ModuleFlagsProvider } from "./context/ModuleFlagsContext";
import FloatingChatbotButton from "./components/common/FloatingChatbotButton";
import PageTrackingListener from "./components/common/PageTrackingListener";

function App() {
  return (
    <PermissionsProvider>
      <ModuleFlagsProvider>
        <AppRoutes />
        <FloatingChatbotButton />
        <PageTrackingListener />
      </ModuleFlagsProvider>
    </PermissionsProvider>
  );
}

export default App;
