
import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/contexts/AuthContext';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { loginSchema, signUpSchema } from '@/lib/validations';
import { z } from 'zod';
import { usePainelInstalavel } from '@/hooks/usePainelInstalavel';
import { limparTemaDoPainel } from '@/hooks/useAdminTheme';

const Auth = () => {
  const { user, signIn, signUp, loading: authLoading } = useAuth();
  const [params] = useSearchParams();
  const [isLoading, setIsLoading] = useState(false);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [formData, setFormData] = useState({
    identifier: '',
    email: '',
    password: '',
    confirmPassword: ''
  });

  // Quem chegou aqui de outra tela volta pra ela depois de entrar. Só caminho
  // interno: um "next" apontando pra fora viraria redirecionamento aberto.
  const proximo = params.get('next');
  const destino = proximo && proximo.startsWith('/') && !proximo.startsWith('//') ? proximo : '/';
  // Login que leva ao painel pode ser instalado como o aplicativo "Ubadesk Painel".
  usePainelInstalavel(destino.startsWith('/admin'));

  // O index.html liga o tema escuro em /admin antes do React; quem cai aqui sem
  // login nunca montou o painel para desligar, e o texto sumia no cartão branco.
  useEffect(limparTemaDoPainel, []);

  // Redirect if already authenticated
  if (user && !authLoading) {
    return <Navigate to={destino} replace />;
  }

  const handleSubmit = async (type: 'signin' | 'signup') => {
    if (isLoading) return;
    setValidationErrors({});

    // Validar inputs
    try {
      if (type === 'signin') {
        loginSchema.parse({ identifier: formData.identifier, password: formData.password });
      } else {
        signUpSchema.parse(formData);
      }
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errors: Record<string, string> = {};
        error.errors.forEach((err) => {
          if (err.path[0]) {
            errors[err.path[0].toString()] = err.message;
          }
        });
        setValidationErrors(errors);
        return;
      }
    }

    setIsLoading(true);
    
    try {
      if (type === 'signin') {
        await signIn(formData.identifier, formData.password);
      } else {
        await signUp(formData.email, formData.password);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({
      ...prev,
      [e.target.name]: e.target.value
    }));
  };

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-hero">
        <Loader2 className="h-8 w-8 animate-spin text-white" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-hero flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="mb-6">
          <Link
            to="/"
            className="inline-flex items-center bg-slate-900/90 hover:bg-slate-900 text-blue-300 hover:text-blue-200 transition-colors px-4 py-2 rounded-lg shadow-soft"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Voltar ao site
          </Link>
        </div>

        <Card className="bg-white/95 backdrop-blur-md shadow-large">
          <CardHeader className="text-center">
            <div className="mb-4">
              <h1 className="text-3xl font-heading text-gradient">
                Ubadesklimp
              </h1>
            </div>
            <CardTitle>Bem-vindo</CardTitle>
            <CardDescription>
              Entre na sua conta ou crie uma nova para continuar
            </CardDescription>
          </CardHeader>
          
          <CardContent>
            <Tabs defaultValue="signin" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="signin">Entrar</TabsTrigger>
                <TabsTrigger value="signup">Cadastrar</TabsTrigger>
              </TabsList>
              
              <TabsContent value="signin" className="space-y-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSubmit('signin');
                  }}
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <Label htmlFor="identifier">E-mail ou usuário</Label>
                    <Input
                      id="identifier"
                      name="identifier"
                      type="text"
                      placeholder="seu@email.com ou usuário"
                      value={formData.identifier}
                      onChange={handleInputChange}
                      required
                    />
                    {validationErrors.identifier && (
                      <p className="text-sm text-destructive">{validationErrors.identifier}</p>
                    )}
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="password">Senha</Label>
                    <Input
                      id="password"
                      name="password"
                      type="password"
                      placeholder="••••••••"
                      value={formData.password}
                      onChange={handleInputChange}
                      required
                    />
                    {validationErrors.password && (
                      <p className="text-sm text-destructive">{validationErrors.password}</p>
                    )}
                  </div>
                  
                  <Button 
                    type="submit" 
                    className="w-full bg-gradient-primary hover:shadow-glow"
                    disabled={isLoading}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Entrando...
                      </>
                    ) : (
                      'Entrar'
                    )}
                  </Button>
                </form>
              </TabsContent>
              
              <TabsContent value="signup" className="space-y-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSubmit('signup');
                  }}
                  className="space-y-4"
                >
                  <div className="space-y-2">
                    <Label htmlFor="signup-email">Email</Label>
                    <Input
                      id="signup-email"
                      name="email"
                      type="email"
                      placeholder="seu@email.com"
                      value={formData.email}
                      onChange={handleInputChange}
                      required
                    />
                    {validationErrors.email && (
                      <p className="text-sm text-destructive">{validationErrors.email}</p>
                    )}
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="signup-password">Senha</Label>
                    <Input
                      id="signup-password"
                      name="password"
                      type="password"
                      placeholder="••••••••"
                      value={formData.password}
                      onChange={handleInputChange}
                      required
                      minLength={6}
                    />
                    {validationErrors.password && (
                      <p className="text-sm text-destructive">{validationErrors.password}</p>
                    )}
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="confirm-password">Confirmar Senha</Label>
                    <Input
                      id="confirm-password"
                      name="confirmPassword"
                      type="password"
                      placeholder="••••••••"
                      value={formData.confirmPassword}
                      onChange={handleInputChange}
                      required
                      minLength={6}
                    />
                    {validationErrors.confirmPassword && (
                      <p className="text-sm text-destructive">{validationErrors.confirmPassword}</p>
                    )}
                  </div>
                  
                  <Button 
                    type="submit" 
                    className="w-full bg-gradient-primary hover:shadow-glow"
                    disabled={isLoading || formData.password !== formData.confirmPassword}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Cadastrando...
                      </>
                    ) : (
                      'Cadastrar'
                    )}
                  </Button>
                </form>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default Auth;
