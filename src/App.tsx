import { BrowserRouter, Route, Routes } from 'react-router-dom'
import Phone from './pages/Phone'
import Screen from './pages/Screen'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Phone />} />
        <Route path="/screen" element={<Screen />} />
      </Routes>
    </BrowserRouter>
  )
}
