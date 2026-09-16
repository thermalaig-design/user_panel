import "./FloatingChatbotButton.css";

const CHATBOT_URL = "https://chatgpt.com/g/g-6a62b9836ff48191acad37b7641af69b-setu-sales-guide-assistant";
const CHATBOT_LOGO = "/chatbot.jfif";

function FloatingChatbotButton() {
  return (
    <a
      className="floating-chatbot-button"
      href={CHATBOT_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Open Setu Sales Guide Assistant"
      title="Setu Sales Guide Assistant"
    >
      <img src={CHATBOT_LOGO} alt="" aria-hidden="true" />
    </a>
  );
}

export default FloatingChatbotButton;
