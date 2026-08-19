import AppRoutes from "./routes/AppRoutes";
import { PermissionsProvider } from "./context/PermissionsContext";
import { ModuleFlagsProvider } from "./context/ModuleFlagsContext";

function App() {
  return (
    <PermissionsProvider>
      <ModuleFlagsProvider>
        <AppRoutes />
      </ModuleFlagsProvider>
    </PermissionsProvider>
  );
}

export default App;
