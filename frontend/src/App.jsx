import AppRoutes from "./routes/AppRoutes";
import { PermissionsProvider } from "./context/PermissionsContext";
import { ModuleFlagsProvider } from "./context/ModuleFlagsContext";
import FloatingChatbotButton from "./components/common/FloatingChatbotButton";

function App() {
  return (
    <PermissionsProvider>
      <ModuleFlagsProvider>
        <AppRoutes />
        <FloatingChatbotButton />
      </ModuleFlagsProvider>
    </PermissionsProvider>
  );
}

export default App;
